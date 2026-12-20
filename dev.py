#!/usr/bin/env python3
"""Pokémon Battle Simulator — 一键启动所有服务。

用法:
    python dev.py                    # 启动 PokéAPI + FastAPI + React（新版 React 为主界面）
    python dev.py --with-streamlit   # 额外启动 Streamlit 旧版 UI（:8501，默认跳过）
    python dev.py --skip pokeapi     # 跳过 PokéAPI（假设它已在运行）
    python dev.py --reload           # FastAPI 加 --reload（改后端代码自动生效）

服务与端口:
    PokéAPI    http://localhost/api/v2   (Docker, 需要 docker compose)
    FastAPI    http://127.0.0.1:8001    (后端 API, 交互文档 /docs)
    Streamlit  http://localhost:8501    (原版 Streamlit UI)
    React      http://localhost:5173    (新版 React UI)

所有服务的日志写入 logs/ 目录。全部就绪后按 Ctrl+C 停止所有服务。

说明:
    - 本脚本会自动定位 conda 环境 ``pokemon-battle`` 的 Python 解释器来运行
      FastAPI 和 Streamlit（依赖安装在该环境中）。
    - 如果某个端口已被占用（服务已在运行），会跳过启动并提示，不会重复拉起。
    - PokéAPI 容器会尝试在后台拉起，但**不会阻塞等待它就绪**（gunicorn 冷启动
      需几十秒）；后端对 PokéAPI 是运行时惰性访问，首次真正请求时自然就绪。

"""

import argparse
import os
import subprocess
import sys
import time

from dev_health import (
    ServiceStatus,
    assess_service,
    http_probe,
    port_open,
    process_alive,
)

ROOT = os.path.dirname(os.path.abspath(__file__))
FRONTEND_DIR = os.path.join(ROOT, "frontend")
LOGS_DIR = os.path.join(ROOT, "logs")
CONDA_ENV = "pokemon-battle"
# PokéAPI 的 docker-compose 在项目目录的兄弟目录（README 里的部署方式）。
POKEAPI_DIR = os.path.normpath(os.path.join(ROOT, "..", "pokeapi"))

SERVICES = {
    # host/port 用于端口探测，url 用于 HTTP 健康检查。末尾带 "/" 直接命中
    # Django 路由，避免 APPEND_SLASH 触发一次 301 重定向。
    "pokeapi":   {"name": "PokéAPI",   "host": "localhost", "port": 80,   "url": "http://localhost/api/v2/pokemon/?limit=1", "doc": "http://localhost/api/v2"},
    "fastapi":   {"name": "FastAPI",   "host": "127.0.0.1", "port": 8001, "url": "http://127.0.0.1:8001/health",          "doc": "http://127.0.0.1:8001/docs"},
    "streamlit": {"name": "Streamlit", "host": "localhost", "port": 8501, "url": "http://localhost:8501/_stcore/health",  "doc": "http://localhost:8501"},
    "react":     {"name": "React",     "host": "localhost", "port": 5173, "url": "http://localhost:5173/",                "doc": "http://localhost:5173"},
}


def log(msg: str) -> None:
    """Print a timestamped status line to stdout."""
    stamp = time.strftime("%H:%M:%S")
    print(f"[{stamp}] {msg}", flush=True)


def echo(*args, **kwargs) -> None:
    """Print a line with no timestamp. Always flushed so output is never stuck
    in a buffer when stdout is a pipe (e.g. run from an IDE or a wrapped shell).
    """
    print(*args, flush=True, **kwargs)


def find_env_python() -> str:
    """定位 conda 环境 ``pokemon-battle`` 的 Python 解释器。

    依赖 (fastapi/uvicorn/streamlit) 装在该环境，而不是当前 shell 的 python。
    """
    exe = sys.executable.lower().replace("\\", "/")
    if f"envs/{CONDA_ENV}/" in exe:
        return sys.executable

    # 通过 conda 找 base 目录，再拼出 env 的 python 路径。
    try:
        base = subprocess.run(
            ["conda", "info", "--base"],
            capture_output=True, text=True, timeout=15,
        ).stdout.strip()
    except Exception:
        base = ""
    if base:
        if os.name == "nt":
            candidate = os.path.join(base, "envs", CONDA_ENV, "python.exe")
        else:
            candidate = os.path.join(base, "envs", CONDA_ENV, "bin", "python")
        if os.path.exists(candidate):
            return candidate

    # 回退：当前解释器（可能缺依赖，会在启动日志里暴露）。
    return sys.executable


def is_healthy(name: str, timeout: float = 2.0) -> bool:
    """Return True when ``name`` is already up and answering its health URL.

    Uses the full tiered check (port then HTTP), so a service answering 404 or
    5xx is *not* treated as already-running (that would mask a real problem).
    """
    svc = SERVICES[name]
    assessment = assess_service(
        name, None, svc["host"], svc["port"], svc["url"], timeout=timeout
    )
    return assessment.status == ServiceStatus.HEALTHY


def tail(path: str, n: int = 12) -> str:
    """Return the last ``n`` lines of a log file (empty on error)."""
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            lines = f.readlines()
        return "".join(lines[-n:]).rstrip()
    except OSError:
        return ""


def kill_tree(proc: subprocess.Popen) -> None:
    """Terminate a process and its whole process tree."""
    if proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
                capture_output=True, timeout=10,
            )
        else:
            import signal
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    except Exception:
        try:
            proc.kill()
        except Exception:
            pass


def start_process(name: str, cmd, cwd: str, procs: dict) -> None:
    """Launch a service with output redirected to ``logs/<name>.log``."""
    os.makedirs(LOGS_DIR, exist_ok=True)
    log_path = os.path.join(LOGS_DIR, f"{name}.log")
    log_file = open(log_path, "w", encoding="utf-8", buffering=1)
    kwargs = dict(
        stdout=log_file, stderr=subprocess.STDOUT, cwd=cwd,
    )
    if os.name == "nt":
        kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True

    proc = subprocess.Popen(cmd, **kwargs)
    log_file.close()  # 子进程持有自己的句柄
    procs[name] = proc
    log(f"{name} 启动中 (pid={proc.pid}) → 日志 logs/{name}.log")


def ensure_pokeapi() -> bool:
    """Kick off the PokéAPI container without blocking on its readiness.

    PokéAPI's gunicorn takes tens of seconds to come up after ``docker compose
    up -d``, but nothing downstream needs it to be ready *before* the other
    services start — the FastAPI backend fetches PokéAPI lazily at runtime. So
    we only (a) short-circuit if it is already up, or (b) start the stack and
    move on. Health feedback for PokéAPI is deliberately not awaited here.
    """
    if is_healthy("pokeapi", timeout=2):
        log("PokéAPI 已在运行")
        return True
    compose = os.path.join(POKEAPI_DIR, "docker-compose.yml")
    if not os.path.exists(compose):
        log("未找到 PokéAPI 的 docker-compose.yml（预期在 ../pokeapi），跳过 PokéAPI 启动")
        return False
    log("PokéAPI 未运行，尝试启动 docker compose（后台拉起，不阻塞）…")
    result = subprocess.run(
        ["docker", "compose", "up", "-d"],
        cwd=POKEAPI_DIR, capture_output=True, text=True,
    )
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip()
        log(f"✗ docker compose 启动失败（exit={result.returncode}）。"
            f"请确认 Docker Desktop 已启动且能正常运行。")
        if detail:
            log(f"  详情：{detail[:400]}")
        return False
    # Fire-and-forget: PokéAPI boots in the background, gunicorn becomes ready
    # in 20~50s. We do NOT wait — the backend tolerates PokéAPI being briefly
    # unavailable and will succeed on its first real request.
    log("  PokéAPI 容器已拉起，gunicorn 将在后台就绪（约 20~50s），继续启动其他服务…")
    return True


def build_commands(args) -> dict:
    """构造各服务的启动命令。返回 {name: (cmd, cwd)}。"""
    py = find_env_python()
    cmds = {}

    # FastAPI
    uvicorn = [py, "-m", "uvicorn", "src.server.app:app",
               "--host", "127.0.0.1", "--port", "8001"]
    if args.reload:
        uvicorn.append("--reload")
    cmds["fastapi"] = (uvicorn, ROOT)

    # Streamlit
    streamlit = [py, "-m", "streamlit", "run", "app.py",
                 "--server.port", "8501", "--server.headless", "true"]
    cmds["streamlit"] = (streamlit, ROOT)

    # React (npm 是 .cmd/.sh，需要 shell)
    npm = "npm.cmd" if os.name == "nt" else "npm"
    cmds["react"] = (f"{npm} run dev", FRONTEND_DIR)

    return cmds


def main() -> None:
    """Parse args, start services, health-check, and clean up on Ctrl+C."""
    parser = argparse.ArgumentParser(description="一键启动 Pokémon Battle 项目")
    parser.add_argument(
        "--skip", default="",
        help="要跳过的服务，逗号分隔（可选: pokeapi,fastapi,streamlit,react）",
    )
    parser.add_argument(
        "--with-streamlit", action="store_true",
        help="额外启动 Streamlit 旧版 UI（默认跳过，React 为主界面）",
    )
    parser.add_argument("--reload", action="store_true", help="FastAPI 加 --reload（热重载）")
    args = parser.parse_args()

    skip = {s.strip().lower() for s in args.skip.split(",") if s.strip()}
    if not args.with_streamlit:
        skip.add("streamlit")
    os.makedirs(LOGS_DIR, exist_ok=True)

    banner = "=" * 62
    echo(banner)
    echo("  Pokémon Battle Simulator — 一键启动")
    echo(banner)

    procs: dict = {}
    try:
        # 1) PokéAPI（Docker）
        if "pokeapi" not in skip:
            ensure_pokeapi()
        else:
            log("跳过 PokéAPI（--skip pokeapi）")

        # 2) FastAPI / Streamlit / React
        cmds = build_commands(args)
        for name, (cmd, cwd) in cmds.items():
            if name in skip:
                log(f"跳过 {name}（--skip）")
                continue
            if is_healthy(name, timeout=2):
                log(f"{name} 已在运行，跳过启动")
                continue
            start_process(name, cmd, cwd, procs)

        if not procs:
            echo("没有需要启动的服务（可能都已运行或全部被跳过）。")
            return

        # 3) 健康检查：每服务独立探测，不互相阻塞。
        echo("\n等待服务就绪…")
        pending = dict(procs)
        # 记录每个服务最后观测到的状态，用于最终汇总与超时诊断。
        last_status: dict = {name: ServiceStatus.STARTING for name in pending}
        deadline = time.time() + 60
        while pending and time.time() < deadline:
            time.sleep(1)
            for name in list(pending.keys()):
                svc = SERVICES[name]
                assessment = assess_service(
                    svc["name"], pending[name], svc["host"], svc["port"], svc["url"], timeout=2
                )
                last_status[name] = assessment.status
                if assessment.status == ServiceStatus.HEALTHY:
                    log(f"✓ {svc['name']} 就绪 (HTTP {assessment.probe.status if assessment.probe else '?'})")
                    del pending[name]
                elif assessment.status == ServiceStatus.FAILED:
                    log(f"✗ {svc['name']} 启动失败。日志尾部：\n{tail(os.path.join(LOGS_DIR, name + '.log'))}")
                    del pending[name]
                # 其余状态（STARTING / PROCESS_RUNNING / PORT_OPEN / UNHEALTHY /
                # TIMEOUT）继续等待，但每个服务独自推进，互不影响。
            # 所有仍在等待的进程都已退出（全部启动失败），不必空等到 60s。
            if pending and all(not process_alive(p) for p in pending.values()):
                break

        # 4) 汇总（含未就绪服务的诊断信息）。
        echo("\n" + banner)
        echo("  服务状态")
        echo(banner)
        for key, svc in SERVICES.items():
            if key in skip and key not in procs:
                status_line = "SKIP"
                detail = ""
            else:
                final = assess_service(
                    svc["name"], procs.get(key), svc["host"], svc["port"], svc["url"], timeout=2
                )
                status_line = final.status.value
                detail = final.detail
            if status_line == "HEALTHY":
                mark = "[OK]"
            elif status_line == "SKIP":
                mark = "[--]"
            else:
                mark = "[!!]"
            echo(f"{mark} {svc['name']:<10} {status_line:<10} {detail}")
        echo(banner)

        # 超时仍未就绪的服务：明确输出检测点、HTTP 码/异常、日志文件位置。
        if pending:
            echo("\n以下服务在超时前仍未就绪：")
            for name in pending.keys():
                svc = SERVICES[name]
                assessment = assess_service(
                    svc["name"], pending[name], svc["host"], svc["port"], svc["url"], timeout=2
                )
                probe = assessment.probe
                if probe is not None and probe.status is not None:
                    reason = f"HTTP {probe.status}"
                elif probe is not None and probe.category == "timeout":
                    reason = "HTTP 响应超时"
                else:
                    reason = probe.error if probe else "端口未监听"
                echo(f"  ✗ {svc['name']}")
                echo(f"      状态: {assessment.status.value}")
                echo(f"      URL:  {svc['url']}")
                echo(f"      原因: {reason}")
                echo(f"      日志: logs/{name}.log")

        echo("\n  服务地址")
        echo(banner)
        for key, svc in SERVICES.items():
            echo(f"  {svc['name']:<10} {svc['doc']}")
        echo(banner)
        echo("  日志目录: logs/   按 Ctrl+C 停止所有服务")
        echo(banner)

        # 5) 前台等待，Ctrl+C 关闭
        while True:
            for name, p in list(procs.items()):
                if p.poll() is not None:
                    log(f"⚠ {name} 已退出 (exit={p.returncode})，日志尾部：\n{tail(os.path.join(LOGS_DIR, name + '.log'))}")
                    del procs[name]
            if not procs:
                log("所有子服务已退出。")
                return
            time.sleep(2)
    except KeyboardInterrupt:
        pass
    finally:
        if procs:
            log("正在停止所有服务…")
            for name, p in procs.items():
                kill_tree(p)
                log(f"已停止 {name}")
            log("全部停止。日志保留在 logs/。")


if __name__ == "__main__":
    main()
