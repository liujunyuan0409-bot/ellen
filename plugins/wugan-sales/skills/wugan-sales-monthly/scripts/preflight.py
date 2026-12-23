"""Run with the same interpreter used for build_report.py; never prints credentials."""
import argparse
import datetime as dt
import importlib.util
import json
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from reliability import VERSION, digest, locate_report_dir, resolve_target, save_report_dir


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--month", required=True)
    parser.add_argument("--dir")
    parser.add_argument("--workbook")
    parser.add_argument("--use-dir", help="用户选定的年度文件夹，记入 config.json，以后都用它")
    parser.add_argument("--create", action="store_true")
    parser.add_argument("--browser-check", help="browser_probe.js 的落盘结果")
    args = parser.parse_args()
    problems = []
    for name in ("openpyxl", "yaml"):
        if importlib.util.find_spec(name) is None:
            problems.append(f"MISSING_DEPENDENCY: {name}; 用当前 Python -m pip install openpyxl pyyaml")
    try:
        if args.use_dir:
            chosen = resolve_target(args.month, args.use_dir, None, args.create).parent.resolve()
            save_report_dir(chosen)
        elif not args.dir and not args.workbook:
            folder, copies = locate_report_dir(args.month)
            if len(copies) > 1:
                print(json.dumps({"copies": [{"path": str(p), "sha256": digest(p),
                    "modified": dt.datetime.fromtimestamp(p.stat().st_mtime).isoformat(" ", "minutes")}
                    for p in copies], "using": str(folder) if folder else None}, ensure_ascii=False, indent=2))
            if folder:
                save_report_dir(folder)
            elif copies:
                raise ValueError("WORKBOOK_DUPLICATES: 有多份内容不同的年度文件；把路径和修改时间给用户看，"
                                 "用户选定后加 --use-dir <文件夹> 重跑，不要写入、不要删除任何一份")
        path = resolve_target(args.month, args.dir, args.workbook, args.create)
        if path.exists() and not problems:
            import openpyxl
            book = openpyxl.load_workbook(path, read_only=True)
            print(json.dumps({"workbook": str(path), "sheets": book.sheetnames}, ensure_ascii=False))
            book.close()
    except Exception as exc:
        problems.append(f"WORKBOOK_CHECK: {exc}")
    if args.browser_check:
        try:
            probe = json.loads(Path(args.browser_check).read_text())
            if isinstance(probe, str):
                probe = json.loads(probe)
            if not probe.get("page_evaluation") or not probe.get("fetch_available"):
                problems.append("BROWSER_UNSUPPORTED: 需要可执行页面 fetch 的 Playwright MCP，不可用只读 DOM evaluate 代替")
            if not probe.get("logged_in"):
                problems.append("NOT_LOGGED_IN: 请用户在 Playwright 浏览器登录")
            if probe.get("origin") != "https://zhyx.eingdong.com":
                problems.append("WRONG_ORIGIN")
        except (ValueError, OSError, AttributeError) as exc:
            problems.append(f"BROWSER_CHECK_INVALID: {exc}")
    else:
        problems.append("BROWSER_UNVERIFIED: 先用 Playwright MCP 执行 browser_probe.js 并传 --browser-check")
    print(json.dumps({"version": VERSION, "python": sys.executable, "ok": not problems, "problems": problems}, ensure_ascii=False, indent=2))
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
