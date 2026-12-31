"""Test the offline UI. Requires the Python Playwright package and Chromium."""
import json
import os
from pathlib import Path

from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM"))
    for width in [330, 390, 1360]:
        page = browser.new_page(viewport={"width":width,"height":870})
        page.goto((root / "index.html").as_uri())
        assert "1 target lost" in page.locator("#report").inner_text()
        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth")
        page.locator("#add button").click()
        assert "arm64 / 2.35" in page.locator("#report").inner_text()
        page.select_option("#kind","lockfile")
        page.set_input_files("#audit",root / "examples/lock-before.json")
        page.click("#run")
        page.wait_for_selector("#report tr .present")
        with page.expect_download() as dl:
            page.click("#download")
        assert json.loads(dl.value.path().read_text())["missing"]==[]
        print("PASS",width)
        page.close()
    browser.close()
