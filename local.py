"""Local ETL runner, HTTP 206 Range + CORS static data server, and Vite dev launcher."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import threading
import time
from pathlib import Path

from pipeline.publish import (
    CHUNK_SIZE,
    RangeCORSRequestHandler,
    ThreadedRangeServer,
    create_data_server,
    parse_byte_range,
    publish_data_to_orphan_branch,
    verify_local_data_server,
)

ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_DATA_DIR = ROOT_DIR / "local_data"
DEFAULT_INPUT_DIR = Path(
    os.environ.get("MLS_OER_INPUT_DIR")
    or (ROOT_DIR.parent / "AI_Teach_OER_QB" / "ASCP")
)

__all__ = [
    "CHUNK_SIZE",
    "DEFAULT_DATA_DIR",
    "DEFAULT_INPUT_DIR",
    "ROOT_DIR",
    "RangeCORSRequestHandler",
    "ThreadedRangeServer",
    "create_data_server",
    "main",
    "parse_byte_range",
    "publish_data_to_orphan_branch",
    "run_etl_subprocess",
    "verify_local_data_server",
]


def _resolve_venv_python() -> str:
    venv_py = ROOT_DIR / "pipeline" / ".venv" / "Scripts" / "python.exe"
    if venv_py.is_file():
        return str(venv_py)
    posix_py = ROOT_DIR / "pipeline" / ".venv" / "bin" / "python"
    if posix_py.is_file():
        return str(posix_py)
    return sys.executable


def run_etl_subprocess(
    input_dir: Path,
    mappings_dir: Path | None,
    data_dir: Path,
    sample: bool,
) -> None:
    """Run pipeline.build_shards via the project venv Python."""
    py_exe = _resolve_venv_python()
    cmd = [
        py_exe,
        "-m",
        "pipeline.build_shards",
        "--input-dir",
        str(input_dir),
        "--output-dir",
        str(data_dir),
    ]
    if mappings_dir:
        cmd.extend(["--mappings-dir", str(mappings_dir)])
    if sample:
        cmd.extend(["--topics", "BB_01", "CH_01"])

    print(f"[local.py] Running ETL ({'sample: BB_01, CH_01' if sample else 'full corpus'})...")
    subprocess.run(cmd, cwd=str(ROOT_DIR), check=True)


def _resolve_npm() -> str | None:
    if os.name == "nt":
        return shutil.which("npm.cmd") or shutil.which("npm")
    return shutil.which("npm")


def main() -> None:
    """Run local ETL, smoke verification, and/or static Range+CORS server + Vite SPA."""
    parser = argparse.ArgumentParser(description="Local ETL and Range+CORS test harness for MLS OER.")
    mode_group = parser.add_mutually_exclusive_group()
    mode_group.add_argument("--sample", action="store_true", help="Build fast 2-topic sample (BB_01 + CH_01).")
    mode_group.add_argument("--full", action="store_true", help="Build full corpus across all topics.")
    parser.add_argument("--skip-etl", action="store_true", help="Skip ETL and reuse existing --data-dir output.")
    parser.add_argument("--input-dir", type=Path, default=DEFAULT_INPUT_DIR, help="Path to ASCP question bank directory.")
    parser.add_argument("--mappings-dir", type=Path, default=None, help="Directory with *_guideline_mapping.md files.")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR, help="Local data directory to build/serve.")
    parser.add_argument("--port-data", type=int, default=8000, help="Port for Range+CORS data server.")
    parser.add_argument("--port-app", type=int, default=5173, help="Port for Vite dev server.")
    parser.add_argument("--throttle-mbps", type=float, default=None, help="Optional Mbps throttle to test progress bars.")
    parser.add_argument("--data-only", action="store_true", help="Serve data only without launching Vite.")
    parser.add_argument("--check", action="store_true", help="Run automated Range/CORS/SHA-256 checks and exit.")
    parser.add_argument(
        "--publish",
        action="store_true",
        help="Verify --data-dir and force-push it as an orphan branch to --publish-repo, then exit.",
    )
    parser.add_argument(
        "--publish-repo",
        type=str,
        default=None,
        help="Target Git repository URL for --publish (defaults to MLS_OER_DATA_REPO env var).",
    )
    parser.add_argument(
        "--publish-branch",
        type=str,
        default="gh-pages",
        help="Target Git branch name for --publish orphan push (default: gh-pages).",
    )
    parser.add_argument(
        "--publish-cname",
        "--cname",
        dest="publish_cname",
        type=str,
        default=os.environ.get("MLS_OER_DATA_CNAME", "data-educators.mlsascp.prof"),
        help="Custom domain written to CNAME on --publish (pass empty string to omit).",
    )
    parser.add_argument(
        "--allow-sample-publish",
        action="store_true",
        help="Explicitly allow publishing a 2-topic --sample build.",
    )
    args = parser.parse_args()

    if args.publish and args.sample and not args.allow_sample_publish:
        print(
            "[local.py] Refusing to publish a --sample build without --allow-sample-publish.",
            file=sys.stderr,
        )
        sys.exit(2)

    publish_repo = ""
    if args.publish:
        publish_repo = (args.publish_repo or os.environ.get("MLS_OER_DATA_REPO") or "").strip()
        if not publish_repo:
            print(
                "[local.py] Missing target repository URL. Pass --publish-repo <url> or set MLS_OER_DATA_REPO.",
                file=sys.stderr,
            )
            sys.exit(2)

    should_run_etl = (args.sample or args.full) and not args.skip_etl
    if should_run_etl:
        run_etl_subprocess(
            input_dir=args.input_dir,
            mappings_dir=args.mappings_dir,
            data_dir=args.data_dir,
            sample=args.sample,
        )
    elif not (args.data_dir / "manifest.json").is_file():
        print(
            f"[local.py] No manifest.json found in {args.data_dir}. Run with --sample or --full first.",
            file=sys.stderr,
        )
        sys.exit(1)

    if args.check:
        ok = verify_local_data_server(args.data_dir, throttle_mbps=args.throttle_mbps)
        sys.exit(0 if ok else 1)

    if args.publish:
        manifest_path = args.data_dir / "manifest.json"
        if manifest_path.is_file() and not args.allow_sample_publish:
            try:
                disk_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                if disk_manifest.get("partialTopicsFilter"):
                    print(
                        "[local.py] Refusing to publish a partial/sample build on disk (partialTopicsFilter is set) without --allow-sample-publish.",
                        file=sys.stderr,
                    )
                    sys.exit(2)
            except (OSError, ValueError):
                pass
        try:
            publish_data_to_orphan_branch(
                args.data_dir,
                repo_url=publish_repo,
                branch=args.publish_branch,
                cname=args.publish_cname,
            )
            sys.exit(0)
        except Exception as exc:
            print(f"[local.py] Publish failed: {exc}", file=sys.stderr)
            sys.exit(1)

    server = create_data_server(
        data_dir=args.data_dir,
        host="127.0.0.1",
        port=args.port_data,
        throttle_mbps=args.throttle_mbps,
        quiet=False,
    )
    server_thread = threading.Thread(target=server.serve_forever, daemon=True)
    server_thread.start()

    throttle_msg = f" (throttled to {args.throttle_mbps} Mbps)" if args.throttle_mbps else ""
    print(f"[local.py] Data server (HTTP 206 + CORS) listening at http://localhost:{args.port_data}{throttle_msg}")

    vite_proc: subprocess.Popen[bytes] | None = None
    pkg_json = ROOT_DIR / "package.json"
    if not args.data_only and pkg_json.is_file():
        npm_exe = _resolve_npm()
        if npm_exe:
            env = os.environ.copy()
            env["VITE_DATA_BASE_URL"] = f"http://localhost:{args.port_data}"
            print(f"[local.py] Starting Vite dev server at http://localhost:{args.port_app}...")
            vite_proc = subprocess.Popen(
                [npm_exe, "run", "dev", "--", "--port", str(args.port_app)],
                cwd=str(ROOT_DIR),
                env=env,
            )
        else:
            print("[local.py] npm not found on PATH; running in data-only mode.")
    elif not args.data_only:
        print("[local.py] No package.json present yet (Phase 1); running data server only. Press Ctrl+C to stop.")

    try:
        while True:
            if vite_proc is not None and vite_proc.poll() is not None:
                break
            time.sleep(0.5)
    except KeyboardInterrupt:
        print("\n[local.py] Shutting down...")
    finally:
        if vite_proc is not None and vite_proc.poll() is None:
            vite_proc.terminate()
            try:
                vite_proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                vite_proc.kill()
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
