"""Vectorised Grimdark Tabletop environment for Python.

    from wh40k_env import Wh40kVecEnv
    env = Wh40kVecEnv(num_envs=16)
    obs, mask = env.reset(seed=0)
    obs, reward, done, mask, info = env.step(actions)

The engine is JavaScript and stays that way. Porting it to Python would mean
maintaining two implementations of a rules engine with a conformance ledger and
34 test suites behind it, and the port would be the slower of the two. Instead a
single node process hosts every environment and this class talks to it over a
pipe -- ONE round-trip per batch step, never per environment. The engine does
roughly 3.5 ms of work per step, so a per-env round-trip would be dominated by
pipe latency.

ACTION MASKING. The number of legal actions varies per env and per step (mean
~9, up to ~310), so `mask` is a bool array of shape (num_envs, max_actions) with
the first n entries True. Apply it to your logits before sampling:

    logits = logits.masked_fill(~torch.as_tensor(mask), -1e9)

The mask comes from the engine's own legality checks, so an action it permits is
never refused. `info['truncated']` counts envs whose legal-action list exceeded
max_actions and had to be cut -- it should be 0, and if it is not the action
space is being silently narrowed.
"""
from __future__ import annotations

import json
import os
import struct
import subprocess
import sys
from typing import Any

import numpy as np

_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class Wh40kVecEnv:
    """A batch of Grimdark Tabletop games behind one node process."""

    def __init__(
        self,
        num_envs: int = 8,
        max_actions: int = 512,
        units: int = 6,
        armies: tuple[str, str] | None = None,
        premade: bool = False,
        node: str = "node",
    ) -> None:
        cmd = [node, os.path.join(_ROOT, "tools", "env_server.js"),
               "--n", str(num_envs), "--units", str(units),
               "--maxActions", str(max_actions)]
        if premade:
            cmd.append("--premade")
        if armies:
            cmd += ["--a", armies[0], "--b", armies[1]]

        # stderr is left attached to the parent so engine warnings are visible;
        # stdout is the binary data channel and carries nothing else.
        self._p = subprocess.Popen(
            cmd, cwd=_ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=None, bufsize=0,
        )
        self.num_envs = num_envs
        self.max_actions = max_actions

        head, _ = self._rpc({"cmd": "info"})
        self.obs_size: int = head["obsSize"]
        self.army_names: list[str] = head.get("armies", [])
        self.observation_shape = (self.obs_size,)

    # ------------------------------------------------------------- plumbing
    def _read_exactly(self, n: int) -> bytes:
        out = bytearray()
        while len(out) < n:
            chunk = self._p.stdout.read(n - len(out))
            if not chunk:
                raise RuntimeError(
                    "env_server closed the pipe. Its stderr is attached to this "
                    "process; the traceback should be above."
                )
            out += chunk
        return bytes(out)

    def _send(self, msg: dict[str, Any]) -> None:
        """Write a command without waiting for the reply.

        Split from _recv so a fleet of servers can be in flight together. With a
        blocking round-trip per server the workers step one after another and add
        almost nothing — measured 107 → 125 → 127 steps/sec for 1 → 2 → 4
        processes, because the client was the serialisation point, not the CPU.
        """
        self._p.stdin.write((json.dumps(msg) + "\n").encode("utf-8"))
        self._p.stdin.flush()

    def _recv(self) -> tuple[dict[str, Any], np.ndarray]:
        (hlen,) = struct.unpack("<I", self._read_exactly(4))
        head = json.loads(self._read_exactly(hlen).decode("utf-8"))
        if not head.get("ok", False):
            raise RuntimeError(f"env_server error: {head.get('error')}")
        # The header states the payload length. Never infer it from n * obsSize:
        # replies that carry no observations still report both, and inferring
        # left the client blocked on bytes that were never sent — a desync that
        # presents as a hang rather than an error.
        n_floats = int(head.get("floats", 0))
        payload = self._read_exactly(n_floats * 4) if n_floats else b""
        if n_floats:
            obs = np.frombuffer(payload, dtype="<f4").reshape(head["n"], head["obsSize"])
        else:
            obs = np.zeros((0, 0), dtype=np.float32)
        return head, obs

    def _rpc(self, msg: dict[str, Any]) -> tuple[dict[str, Any], np.ndarray]:
        self._send(msg)
        return self._recv()

    def _mask(self, n_actions: list[int]) -> np.ndarray:
        m = np.zeros((self.num_envs, self.max_actions), dtype=bool)
        for i, n in enumerate(n_actions):
            m[i, : max(1, min(n, self.max_actions))] = True
        return m

    # ------------------------------------------------------------------ api
    def reset(self, seed: int | None = None) -> tuple[np.ndarray, np.ndarray]:
        """Reset every env. `seed` seeds env i with seed+i, so a batch is
        reproducible without every env replaying the same game."""
        seeds = None if seed is None else [seed + i for i in range(self.num_envs)]
        head, obs = self._rpc({"cmd": "reset", "seeds": seeds})
        return obs.copy(), self._mask(head["nActions"])

    def step_async(self, actions) -> None:
        """Dispatch a step without blocking. Pair with step_wait()."""
        acts = [int(a) for a in np.asarray(actions).reshape(-1)]
        self._send({"cmd": "step", "actions": acts})

    def step_wait(self):
        head, obs = self._recv()
        info = {"truncated": head.get("truncated", 0),
                "n_actions": np.asarray(head["nActions"], dtype=np.int32)}
        return (obs.copy(),
                np.asarray(head["rewards"], dtype=np.float32),
                np.asarray(head["dones"], dtype=bool),
                self._mask(head["nActions"]),
                info)

    def step(self, actions) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, dict]:
        """Advance every env by one action.

        Envs auto-reset when they finish, so the observation returned for a
        done env is the first of the next episode -- cut the bootstrap on
        `done`, as with any vectorised API.
        """
        acts = [int(a) for a in np.asarray(actions).reshape(-1)]
        head, obs = self._rpc({"cmd": "step", "actions": acts})
        info = {"truncated": head.get("truncated", 0),
                "n_actions": np.asarray(head["nActions"], dtype=np.int32)}
        return (obs.copy(),
                np.asarray(head["rewards"], dtype=np.float32),
                np.asarray(head["dones"], dtype=bool),
                self._mask(head["nActions"]),
                info)

    def close(self) -> None:
        if self._p.poll() is None:
            try:
                self._p.stdin.write(b'{"cmd":"close"}\n')
                self._p.stdin.flush()
            except (BrokenPipeError, OSError):
                pass
            try:
                self._p.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self._p.kill()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


class Wh40kFleet:
    """Several env_server processes stepped concurrently.

    One node process is single-threaded, so putting more environments in it
    amortises pipe latency but buys no parallelism. Real throughput comes from
    several processes -- and only if the client dispatches to all of them before
    waiting on any, which is what step() does here.

        fleet = Wh40kFleet(num_workers=6, envs_per_worker=8)   # 48 envs
        obs, mask = fleet.reset(seed=0)
        obs, reward, done, mask, info = fleet.step(actions)    # actions: (48,)
    """

    def __init__(self, num_workers: int = 4, envs_per_worker: int = 8, **kw) -> None:
        self.workers = [Wh40kVecEnv(num_envs=envs_per_worker, **kw) for _ in range(num_workers)]
        self.envs_per_worker = envs_per_worker
        self.num_envs = num_workers * envs_per_worker
        self.obs_size = self.workers[0].obs_size
        self.max_actions = self.workers[0].max_actions

    def reset(self, seed: int | None = None):
        for i, w in enumerate(self.workers):
            s = None if seed is None else seed + i * self.envs_per_worker
            w._send({"cmd": "reset",
                     "seeds": None if s is None else [s + j for j in range(self.envs_per_worker)]})
        obs, masks = [], []
        for w in self.workers:
            head, o = w._recv()
            obs.append(o.copy()); masks.append(w._mask(head["nActions"]))
        return np.concatenate(obs), np.concatenate(masks)

    def step(self, actions):
        a = np.asarray(actions).reshape(self.num_envs)
        # dispatch to every worker FIRST, then collect — otherwise the workers
        # run one at a time and the fleet is no faster than a single process
        for i, w in enumerate(self.workers):
            w.step_async(a[i * self.envs_per_worker:(i + 1) * self.envs_per_worker])
        obs, rew, done, masks, trunc = [], [], [], [], 0
        for w in self.workers:
            o, r, d, m, info = w.step_wait()
            obs.append(o); rew.append(r); done.append(d); masks.append(m)
            trunc += int(info["truncated"])
        return (np.concatenate(obs), np.concatenate(rew), np.concatenate(done),
                np.concatenate(masks), {"truncated": trunc})

    def close(self):
        for w in self.workers:
            w.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def _selftest() -> int:
    """python tools/wh40k_env.py -- shape, masking, determinism, throughput."""
    import time

    ok = True

    def check(cond, msg, extra=""):
        nonlocal ok
        ok = ok and bool(cond)
        print(("PASS  " if cond else "FAIL  ") + msg + (f"  {extra}" if extra else ""))

    with Wh40kVecEnv(num_envs=8) as env:
        obs, mask = env.reset(seed=0)
        check(obs.shape == (8, env.obs_size), "observation batch shape", str(obs.shape))
        check(obs.dtype == np.float32, "float32", str(obs.dtype))
        check(np.isfinite(obs).all(), "no NaN or inf crosses the bridge")
        check(abs(obs).max() <= 1.001, "scaled into [-1,1]", f"max {abs(obs).max():.3f}")
        check(mask.shape == (8, env.max_actions), "mask shape", str(mask.shape))
        check(mask.any(axis=1).all(), "every env has at least one legal action")

        rng = np.random.default_rng(0)
        total_trunc = 0
        for _ in range(60):
            acts = [int(rng.integers(0, max(1, int(n)))) for n in mask.sum(axis=1)]
            obs, rew, done, mask, info = env.step(acts)
            total_trunc += int(info["truncated"])
        check(np.isfinite(obs).all(), "observations stay finite after 60 batch steps")
        check(rew.shape == (8,) and done.shape == (8,), "reward and done shapes",
              f"{rew.shape} {done.shape}")
        check(total_trunc == 0, "no env exceeded max_actions", f"truncated {total_trunc}")

    # determinism across processes, which is what makes a run repeatable
    def trace(seed):
        with Wh40kVecEnv(num_envs=4) as e:
            o, m = e.reset(seed=seed)
            r = np.random.default_rng(7)
            acc = []
            for _ in range(40):
                a = [int(r.integers(0, max(1, int(n)))) for n in m.sum(axis=1)]
                o, rw, d, m, _ = e.step(a)
                acc.append((rw.round(6).tolist(), d.tolist()))
            return acc

    check(trace(11) == trace(11), "same seed replays identically in a fresh process")
    check(trace(11) != trace(12), "a different seed gives a different batch")

    for n in (8, 32):
        with Wh40kVecEnv(num_envs=n) as e:
            o, m = e.reset(seed=1)
            r = np.random.default_rng(1)
            t0 = time.time()
            steps = 0
            while time.time() - t0 < 5:
                a = [int(r.integers(0, max(1, int(k)))) for k in m.sum(axis=1)]
                o, rw, d, m, _ = e.step(a)
                steps += n
            print(f"      throughput, {n:>2} envs: {steps / (time.time() - t0):,.0f} steps/sec")

    print("\nOK" if ok else "\nFAILURES")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(_selftest())
