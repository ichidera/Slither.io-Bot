"""Panel-owned start action and mobile-responsive layout checks.

    python tests/trainer/suites/test_panel.py
    python tests/trainer/suites/test_panel.py --headed

All pages are local fixtures; the suite never contacts slither.io.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[3]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from src.launcher.browser import add_browser_args, launch_browser
from tests.trainer.helpers.paths import FIXTURES, require_bundle

TRAINER = str(require_bundle())
START = FIXTURES / "start.html"
MOBILE_UA = (
    "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36"
)
MOBILE_VIEWPORTS = [
    ("portrait", 390, 844),
    ("landscape", 844, 390),
    ("small", 320, 568),
]
TOUCH_MIN = 40
BUTTON_MIN = 44
results = []


def check(name, ok, detail=""):
    results.append((name, bool(ok), detail))
    print(("PASS" if ok else "FAIL"), name, detail)


def shadow(page, expr):
    return page.evaluate(
        "(expr) => { const root = document.getElementById('slither-trainer-host').shadowRoot; return eval(expr); }",
        expr,
    )


def box(page, element_id):
    return shadow(
        page,
        f"(() => {{ const e = root.getElementById('{element_id}');"
        " if (!e || !e.getClientRects().length) return null;"
        " const r = e.getBoundingClientRect();"
        " return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom}; })()",
    )


def click_box(page, rect):
    page.mouse.click(rect["x"] + rect["w"] / 2, rect["y"] + rect["h"] / 2)


def snap(page):
    return page.evaluate(
        """() => {
          const t = window.__slitherTrainer;
          const root = document.getElementById('slither-trainer-host').shadowRoot;
          const start = root.getElementById('startBtn');
          const runbar = root.getElementById('runbar');
          const take = root.getElementById('takeBtn');
          const rel = root.getElementById('releaseBtn');
          return {
            state: {
              takeover: t.state.takeover,
              armed: t.state.armed,
              startPending: t.state.startPending,
              sessionId: t.state.sessionId,
              mode: t.state.mode
            },
            settingsNick: t.settings.nickname,
            playClicks: window.__playClicks,
            startedNick: window.__startedNick,
            pageClicks: window.__pageClicks,
            pagePointers: window.__pagePointers,
            pageTouches: window.__pageTouches,
            pageKeys: window.__pageKeys,
            pageNick: document.getElementById('nick').value,
            nickname: root.getElementById('nickname').value,
            startText: start.textContent,
            startDisabled: start.disabled,
            startVisible: !!start.getClientRects().length,
            runbarHidden: runbar.hidden,
            runbarVisible: !!runbar.getClientRects().length,
            takeText: take.textContent,
            takeDisabled: take.disabled,
            takeClass: take.className,
            releaseDisabled: rel.disabled,
            status: root.getElementById('status').textContent
          };
        }"""
    )


def install_live_run(page, run_id):
    page.evaluate(
        """(id) => {
          const pts = [];
          for (let i = 0; i < 20; i++) {
            pts.push({ xx: 16184 + i * 10, yy: 16384, dying: false });
          }
          const me = {
            id, xx: 16384, yy: 16384, ang: 0, eang: 0, wang: 0,
            sp: 5.5, sc: 1.2, scang: 1, sct: 20, rsc: 0, fam: 0, wmd: false,
            pts
          };
          window.slither = me;
          window.slithers = [me];
          window.playing = true;
          window.foods = [];
          window.grd = 16384;
          window.flux_grd = 9000;
          window.real_flux_grd = 9000;
        }""",
        run_id,
    )


def open_desktop(browser, width=1280, height=800):
    context = browser.new_context(viewport={"width": width, "height": height})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(START.as_uri())
    page.add_script_tag(path=TRAINER)
    page.wait_for_timeout(450)
    return context, page, errors


def open_mobile(browser, width, height):
    context = browser.new_context(
        viewport={"width": width, "height": height},
        is_mobile=True,
        has_touch=True,
        device_scale_factor=2.75,
        user_agent=MOBILE_UA,
    )
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(START.as_uri())
    page.add_script_tag(path=TRAINER)
    page.wait_for_timeout(450)
    return context, page, errors


def mobile_metrics(page):
    return page.evaluate(
        """() => {
          const root = document.getElementById('slither-trainer-host').shadowRoot;
          const byId = (id) => root.getElementById(id);
          const box = (el) => {
            if (!el || !el.getClientRects().length) return null;
            const r = el.getBoundingClientRect();
            return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};
          };
          const panel = byId('panel');
          const body = byId('body');
          const hdr = byId('hdr');
          const start = byId('startBtn');
          const take = byId('takeBtn');
          const release = byId('releaseBtn');
          return {
            vw: window.innerWidth,
            vh: window.innerHeight,
            panel: box(panel),
            body: box(body),
            hdr: box(hdr),
            start: box(start),
            take: box(take),
            release: box(release),
            icons: [box(byId('minBtn')), box(byId('hideBtn'))],
            radar: box(byId('radar').parentElement),
            bodyScrollH: body.scrollHeight,
            bodyClientH: body.clientHeight,
            bodyScrollW: body.scrollWidth,
            bodyClientW: body.clientWidth,
            hdrScrollW: hdr.scrollWidth,
            hdrClientW: hdr.clientWidth,
            startScrollW: start.scrollWidth,
            startClientW: start.clientWidth,
            bodyOverflowY: getComputedStyle(body).overflowY,
            hdrTouchAction: getComputedStyle(hdr).touchAction,
            startText: start.textContent,
            startDisabled: start.disabled,
            coarse: matchMedia('(pointer: coarse)').matches
          };
        }"""
    )


def run_desktop_start_flow(browser):
    context, page, errors = open_desktop(browser)
    try:
        s = snap(page)
        check(
            "start screen waits without auto starting",
            s["playClicks"] == 0
            and not s["state"]["startPending"]
            and not s["state"]["takeover"],
            f'playClicks={s["playClicks"]}',
        )
        check(
            "Start run is visible and enabled on the start screen",
            s["runbarVisible"]
            and s["startVisible"]
            and not s["startDisabled"]
            and s["startText"] == "Start run",
            f'text={s["startText"]!r} disabled={s["startDisabled"]}',
        )
        start_rect = box(page, "startBtn")
        radar_rect = box(page, "radar")
        check(
            "Start run is placed above the radar",
            start_rect and radar_rect and start_rect["bottom"] <= radar_rect["y"] + 1,
            f'startBottom={start_rect and start_rect["bottom"]} radarTop={radar_rect and radar_rect["y"]}',
        )

        nick_rect = box(page, "nickname")
        click_box(page, nick_rect)
        page.keyboard.type("TestPilot")
        page.wait_for_timeout(80)
        s = snap(page)
        check("nickname input works inside the panel", s["nickname"] == "TestPilot", s["nickname"])
        check("nickname input does not leak keys to the page", s["pageKeys"] == 0, s["pageKeys"])
        check(
            "nickname is not written to the page until Start run",
            s["pageNick"] == "" and s["startedNick"] == "",
            f'pageNick={s["pageNick"]!r}',
        )

        click_box(page, box(page, "startBtn"))
        page.wait_for_timeout(150)
        s = snap(page)
        check(
            "panel Start run invokes game start exactly once",
            s["playClicks"] == 1
            and s["startedNick"] == "TestPilot"
            and s["pageNick"] == "TestPilot",
            f'playClicks={s["playClicks"]} startedNick={s["startedNick"]!r}',
        )
        check(
            "panel Start click stays hidden from page listeners",
            s["pageClicks"] == 0
            and s["pagePointers"] == 0
            and s["pageTouches"] == 0
            and s["pageKeys"] == 0,
            f'clicks={s["pageClicks"]} pointers={s["pagePointers"]} touches={s["pageTouches"]} keys={s["pageKeys"]}',
        )
        check(
            "Start run enters pending state",
            s["state"]["startPending"]
            and s["startDisabled"]
            and s["startText"].startswith("Starting"),
            f'pending={s["state"]["startPending"]} text={s["startText"]!r}',
        )

        click_box(page, box(page, "startBtn"))
        page.wait_for_timeout(120)
        s = snap(page)
        check("duplicate Start click while pending is ignored", s["playClicks"] == 1, s["playClicks"])

        install_live_run(page, 7)
        page.wait_for_timeout(350)
        s = snap(page)
        check(
            "live run clears pending and session is tracked",
            not s["state"]["startPending"]
            and s["state"]["sessionId"] == 7,
            f'pending={s["state"]["startPending"]} session={s["state"]["sessionId"]}',
        )
        check(
            "live run hides Start run and exposes Take over",
            s["runbarHidden"]
            and not s["startVisible"]
            and s["takeText"] == "Take over now"
            and not s["takeDisabled"]
            and "primary" in s["takeClass"].split(),
            f'runbarHidden={s["runbarHidden"]} take={s["takeText"]!r}',
        )
        check(
            "starting a run does not auto-take over",
            not s["state"]["takeover"] and not s["state"]["armed"],
            f'takeover={s["state"]["takeover"]} armed={s["state"]["armed"]}',
        )

        click_box(page, box(page, "takeBtn"))
        page.wait_for_timeout(180)
        s = snap(page)
        check(
            "Take over works after panel-owned start",
            s["state"]["takeover"] and s["state"]["mode"] != "idle",
            f'takeover={s["state"]["takeover"]} mode={s["state"]["mode"]}',
        )
        click_box(page, box(page, "releaseBtn"))
        page.wait_for_timeout(150)
        s = snap(page)
        check("Release still works after start", not s["state"]["takeover"], s["state"]["takeover"])

        page.evaluate("() => { window.__slitherTrainer.tune.SESSION_GRACE_MS = 60; }")
        page.evaluate(
            """() => {
              window.playing = false;
              window.slither = null;
              window.slithers = [];
              window.play_btn.disabled = false;
            }"""
        )
        page.wait_for_timeout(260)
        s = snap(page)
        check(
            "session end never restarts automatically",
            s["playClicks"] == 1
            and s["state"]["sessionId"] is None
            and not s["state"]["startPending"]
            and s["runbarVisible"]
            and not s["startDisabled"]
            and s["startText"] == "Start run",
            f'playClicks={s["playClicks"]} session={s["state"]["sessionId"]} text={s["startText"]!r}',
        )

        click_box(page, box(page, "startBtn"))
        page.wait_for_timeout(120)
        s = snap(page)
        check(
            "explicit Play again starts another run",
            s["playClicks"] == 2 and s["state"]["startPending"],
            f'playClicks={s["playClicks"]} pending={s["state"]["startPending"]}',
        )
        check("desktop panel start flow has no page errors", not errors, "; ".join(errors[:2]))
    finally:
        context.close()


def run_arm_integration(browser):
    context, page, errors = open_desktop(browser)
    try:
        click_box(page, box(page, "takeBtn"))
        page.wait_for_timeout(160)
        s = snap(page)
        check(
            "Take over arms on the start screen",
            s["state"]["armed"] and s["takeText"] == "Armed for next run",
            f'armed={s["state"]["armed"]} text={s["takeText"]!r}',
        )
        click_box(page, box(page, "startBtn"))
        page.wait_for_timeout(100)
        s = snap(page)
        check("armed Start run invokes game start once", s["playClicks"] == 1, s["playClicks"])

        install_live_run(page, 42)
        page.wait_for_timeout(350)
        s = snap(page)
        check(
            "armed panel start auto-takes over the new run",
            s["state"]["takeover"] and s["state"]["sessionId"] == 42 and s["playClicks"] == 1,
            f'takeover={s["state"]["takeover"]} session={s["state"]["sessionId"]}',
        )
        check("arm integration has no page errors", not errors, "; ".join(errors[:2]))
    finally:
        context.close()


def run_missing_start_api(browser):
    context = browser.new_context(viewport={"width": 1000, "height": 700})
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    try:
        page.goto(START.as_uri())
        page.evaluate("() => { delete window.play_btn; }")
        page.add_script_tag(path=TRAINER)
        page.wait_for_timeout(400)
        s = snap(page)
        check(
            "Start run stays disabled without a game start API",
            s["runbarVisible"]
            and s["startDisabled"]
            and s["startText"] == "Start run",
            f'disabled={s["startDisabled"]} text={s["startText"]!r}',
        )
        shadow(page, "root.getElementById('startBtn').click()")
        page.wait_for_timeout(80)
        s = snap(page)
        check(
            "disabled Start run cannot click the page",
            s["playClicks"] == 0 and not s["state"]["startPending"] and not errors,
            f'playClicks={s["playClicks"]} errors={errors[:1]}',
        )
    finally:
        context.close()


def run_mobile_layout(browser):
    for name, width, height in MOBILE_VIEWPORTS:
        context, page, errors = open_mobile(browser, width, height)
        try:
            m = mobile_metrics(page)
            panel = m["panel"]
            expected_width = min(360, width - 16)
            check(
                f"{name}: panel fits inside the viewport",
                panel is not None
                and panel["x"] >= -0.5
                and panel["y"] >= -0.5
                and panel["right"] <= width + 0.5
                and panel["bottom"] <= height + 0.5,
                f'panel={panel} viewport={width}x{height}',
            )
            check(
                f"{name}: panel uses mobile width and safe margin",
                panel is not None
                and abs(panel["w"] - expected_width) <= 1.5
                and abs((width - panel["right"]) - 8) <= 1.5
                and abs(panel["y"] - 8) <= 1.5,
                f'width={panel and panel["w"]} rightGap={panel and width - panel["right"]} top={panel and panel["y"]}',
            )
            check(
                f"{name}: no horizontal overflow in panel or header",
                m["bodyScrollW"] <= m["bodyClientW"] + 1
                and m["hdrScrollW"] <= m["hdrClientW"] + 1
                and m["startScrollW"] <= m["startClientW"] + 1,
                f'body={m["bodyScrollW"]}/{m["bodyClientW"]} hdr={m["hdrScrollW"]}/{m["hdrClientW"]}',
            )
            start = m["start"]
            check(
                f"{name}: Start run is visible near the top",
                start is not None
                and start["w"] > 0
                and start["bottom"] <= m["body"]["bottom"] + 1
                and start["bottom"] <= height + 0.5
                and m["startText"] == "Start run"
                and not m["startDisabled"],
                f'start={start} body={m["body"]} text={m["startText"]!r}',
            )
            buttons_ok = (
                m["start"]["h"] >= BUTTON_MIN - 0.5
                and m["take"]["h"] >= BUTTON_MIN - 0.5
                and m["release"]["h"] >= BUTTON_MIN - 0.5
            )
            check(
                f"{name}: touch buttons meet the 44px target",
                buttons_ok,
                f'heights={m["start"]["h"]:.1f},{m["take"]["h"]:.1f},{m["release"]["h"]:.1f}',
            )
            icons_ok = all(
                icon is not None and icon["w"] >= TOUCH_MIN - 0.5 and icon["h"] >= TOUCH_MIN - 0.5
                for icon in m["icons"]
            )
            check(
                f"{name}: header icons are touch-sized",
                icons_ok,
                f'icons={[(round(i["w"], 1), round(i["h"], 1)) if i else None for i in m["icons"]]}',
            )
            check(
                f"{name}: panel body scrolls and header drag is reserved",
                m["bodyOverflowY"] == "auto" and m["hdrTouchAction"] == "none",
                f'overflow={m["bodyOverflowY"]} hdrTouch={m["hdrTouchAction"]}',
            )
            if height <= 520:
                check(
                    f"{name}: short viewports compact the radar",
                    m["radar"] is not None and m["radar"]["w"] <= 145,
                    f'radar={m["radar"]}',
                )
                scrolled = shadow(
                    page,
                    "(() => { const b = root.getElementById('body'); b.scrollTop = b.scrollHeight;"
                    " return {scrollTop:b.scrollTop, scrollHeight:b.scrollHeight, clientHeight:b.clientHeight}; })()",
                )
                check(
                    f"{name}: panel body scrolls to reach lower controls",
                    scrolled["scrollHeight"] > scrolled["clientHeight"] and scrolled["scrollTop"] > 0,
                    scrolled,
                )
            else:
                check(
                    f"{name}: portrait radar keeps a usable touch size",
                    m["radar"] is not None and 150 <= m["radar"]["w"] <= 172,
                    f'radar={m["radar"]}',
                )

            if name == "portrait":
                start = m["start"]
                page.touchscreen.tap(
                    start["x"] + start["w"] / 2,
                    start["y"] + start["h"] / 2,
                )
                page.wait_for_timeout(160)
                s = snap(page)
                check(
                    "portrait: touch tap on panel Start runs the game action",
                    s["playClicks"] == 1
                    and s["state"]["startPending"]
                    and s["startDisabled"],
                    f'playClicks={s["playClicks"]} pending={s["state"]["startPending"]}',
                )
                check(
                    "portrait: touch on panel does not leak to page listeners",
                    s["pageClicks"] == 0
                    and s["pagePointers"] == 0
                    and s["pageTouches"] == 0,
                    f'clicks={s["pageClicks"]} pointers={s["pagePointers"]} touches={s["pageTouches"]}',
                )
                page.touchscreen.tap(4, height - 4)
                page.wait_for_timeout(100)
                s = snap(page)
                check(
                    "portrait: touch outside the panel stays blocked",
                    s["pageClicks"] == 0
                    and s["pagePointers"] == 0
                    and s["pageTouches"] == 0,
                    f'clicks={s["pageClicks"]} pointers={s["pagePointers"]} touches={s["pageTouches"]}',
                )
            check(f"{name}: mobile layout has no page errors", not errors, "; ".join(errors[:2]))
        finally:
            context.close()


def scaled_mobile_metrics(page):
    return page.evaluate(
        """() => {
          const host = document.getElementById('slither-trainer-host');
          const root = host.shadowRoot;
          const vv = window.visualViewport;
          const s = vv && vv.scale ? vv.scale : 1;
          const layoutBox = (el) => {
            if (!el || !el.getClientRects().length) return null;
            const r = el.getBoundingClientRect();
            return {x:r.x,y:r.y,w:r.width,h:r.height,right:r.right,bottom:r.bottom};
          };
          const phys = (b) => b ? {
            x:b.x*s, y:b.y*s, w:b.w*s, h:b.h*s, right:b.right*s, bottom:b.bottom*s
          } : null;
          const byId = (id) => root.getElementById(id);
          const body = byId('body');
          const hdr = byId('hdr');
          const start = byId('startBtn');
          return {
            scale: s,
            vw: window.innerWidth * s,
            vh: window.innerHeight * s,
            zoom: parseFloat(host.style.zoom) || 1,
            shortClass: host.classList.contains('short-viewport'),
            narrowClass: host.classList.contains('narrow-viewport'),
            panel: phys(layoutBox(byId('panel'))),
            start: phys(layoutBox(start)),
            take: phys(layoutBox(byId('takeBtn'))),
            release: phys(layoutBox(byId('releaseBtn'))),
            icons: [phys(layoutBox(byId('minBtn'))), phys(layoutBox(byId('hideBtn')))],
            radar: phys(layoutBox(byId('radar').parentElement)),
            bodyScrollW: body.scrollWidth,
            bodyClientW: body.clientWidth,
            hdrScrollW: hdr.scrollWidth,
            hdrClientW: hdr.clientWidth,
            startScrollW: start.scrollWidth,
            startClientW: start.clientWidth,
            bodyScrollH: body.scrollHeight,
            bodyClientH: body.clientHeight,
            bodyOverflowY: getComputedStyle(body).overflowY,
            hdrTouchAction: getComputedStyle(hdr).touchAction,
            startText: start.textContent,
            startDisabled: start.disabled,
            startLayout: layoutBox(start),
            hdrLayout: layoutBox(hdr)
          };
        }"""
    )


def run_scaled_mobile_layout(browser):
    template = START.read_text(encoding="utf-8")
    html = template.replace(
        'content="width=device-width, initial-scale=1"',
        'content="width=device-width, initial-scale=0.7, maximum-scale=0.7"',
    )
    cases = [
        ("scaled portrait", 390, 844, False),
        ("scaled landscape", 844, 390, True),
    ]
    for name, width, height, expect_short in cases:
        context = browser.new_context(
            viewport={"width": width, "height": height},
            is_mobile=True,
            has_touch=True,
            device_scale_factor=2.75,
            user_agent=MOBILE_UA,
        )
        page = context.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        try:
            page.set_content(html)
            page.add_script_tag(path=TRAINER)
            page.wait_for_timeout(500)
            m = scaled_mobile_metrics(page)
            panel = m["panel"]
            check(
                f"{name}: page zoom is detected and compensated",
                0.65 <= m["scale"] <= 0.75 and abs(m["zoom"] - 1 / m["scale"]) < 0.02,
                f'scale={m["scale"]:.4f} zoom={m["zoom"]:.4f}',
            )
            expected_width = min(360, width - 16)
            check(
                f"{name}: panel fits the physical viewport",
                panel is not None
                and panel["x"] >= -0.5
                and panel["y"] >= -0.5
                and panel["right"] <= width + 1
                and panel["bottom"] <= height + 1
                and abs(panel["w"] - expected_width) <= 2
                and abs(panel["y"] - 8) <= 1.5
                and abs((width - panel["right"]) - 8) <= 1.5,
                f'panel={panel} viewport={width}x{height} physical={m["vw"]:.1f}x{m["vh"]:.1f}',
            )
            check(
                f"{name}: panel has no horizontal overflow",
                m["bodyScrollW"] <= m["bodyClientW"] + 1
                and m["hdrScrollW"] <= m["hdrClientW"] + 1
                and m["startScrollW"] <= m["startClientW"] + 1,
                f'body={m["bodyScrollW"]}/{m["bodyClientW"]} hdr={m["hdrScrollW"]}/{m["hdrClientW"]}',
            )
            buttons_ok = (
                m["start"]["h"] >= BUTTON_MIN - 0.5
                and m["take"]["h"] >= BUTTON_MIN - 0.5
                and m["release"]["h"] >= BUTTON_MIN - 0.5
            )
            icons_ok = all(
                icon is not None and icon["w"] >= TOUCH_MIN - 0.5 and icon["h"] >= TOUCH_MIN - 0.5
                for icon in m["icons"]
            )
            check(
                f"{name}: touch targets keep physical size under page zoom",
                buttons_ok and icons_ok and not m["startDisabled"] and m["startText"] == "Start run",
                f'buttons={m["start"]["h"]:.1f},{m["take"]["h"]:.1f},{m["release"]["h"]:.1f}'
                f' icons={[(round(i["w"], 1), round(i["h"], 1)) if i else None for i in m["icons"]]}',
            )
            check(
                f"{name}: short-screen class follows physical height",
                m["shortClass"] == expect_short and not m["narrowClass"],
                f'short={m["shortClass"]} narrow={m["narrowClass"]} physicalHeight={m["vh"]:.1f}',
            )
            if expect_short:
                check(
                    f"{name}: compact radar is applied on the scaled landscape screen",
                    m["radar"] is not None and m["radar"]["w"] <= 145,
                    f'radar={m["radar"]}',
                )
                scrolled = shadow(
                    page,
                    "(() => { const b = root.getElementById('body'); b.scrollTop = b.scrollHeight;"
                    " return {scrollTop:b.scrollTop, scrollHeight:b.scrollHeight, clientHeight:b.clientHeight}; })()",
                )
                check(
                    f"{name}: body scrolls with physical height intact",
                    m["bodyOverflowY"] == "auto"
                    and m["hdrTouchAction"] == "none"
                    and m["bodyScrollH"] > m["bodyClientH"]
                    and scrolled["scrollTop"] > 0,
                    scrolled,
                )
                before = page.evaluate(
                    "() => { const r = document.getElementById('slither-trainer-host').getBoundingClientRect();"
                    " return {x:r.x,y:r.y}; }"
                )
                hdr = m["hdrLayout"]
                cx = hdr["x"] + hdr["w"] / 2
                cy = hdr["y"] + hdr["h"] / 2
                page.mouse.move(cx, cy)
                page.mouse.down()
                page.mouse.move(cx - 80, cy, steps=4)
                page.mouse.up()
                page.wait_for_timeout(120)
                after = page.evaluate(
                    "() => { const r = document.getElementById('slither-trainer-host').getBoundingClientRect();"
                    " return {x:r.x,y:r.y, pointers:window.__pagePointers}; }"
                )
                check(
                    f"{name}: header drag tracks correctly under page zoom",
                    before["x"] - after["x"] > 55
                    and abs(after["y"] - before["y"]) < 1.5
                    and after["pointers"] == 0,
                    f'before={before} after={after}',
                )
            else:
                check(
                    f"{name}: radar stays touch-sized on scaled portrait",
                    m["radar"] is not None and 150 <= m["radar"]["w"] <= 172,
                    f'radar={m["radar"]}',
                )
                start_layout = m["startLayout"]
                page.touchscreen.tap(
                    start_layout["x"] + start_layout["w"] / 2,
                    start_layout["y"] + start_layout["h"] / 2,
                )
                page.wait_for_timeout(160)
                s = snap(page)
                check(
                    f"{name}: touch tap reaches the scaled panel Start button",
                    s["playClicks"] == 1
                    and s["state"]["startPending"]
                    and s["pageClicks"] == 0
                    and s["pagePointers"] == 0
                    and s["pageTouches"] == 0,
                    f'playClicks={s["playClicks"]} pending={s["state"]["startPending"]}'
                    f' pageClicks={s["pageClicks"]} pointers={s["pagePointers"]} touches={s["pageTouches"]}',
                )
                page.evaluate("() => window.__slitherTrainer.hide()")
                page.wait_for_timeout(120)
                tab = page.evaluate(
                    """() => {
                      const host = document.getElementById('slither-trainer-host');
                      const el = host.shadowRoot.getElementById('tab');
                      const s = visualViewport ? visualViewport.scale : 1;
                      const r = el.getBoundingClientRect();
                      return {x:r.x*s, y:r.y*s, w:r.width*s, h:r.height*s,
                              right:r.right*s, bottom:r.bottom*s};
                    }"""
                )
                check(
                    f"{name}: hidden-tab restore button stays on screen and touch-sized",
                    abs(tab["w"] - 46) <= 2
                    and abs(tab["h"] - 46) <= 2
                    and abs(tab["y"] - 8) <= 1.5
                    and abs((width - tab["right"]) - 8) <= 1.5
                    and tab["right"] <= width + 1
                    and tab["bottom"] <= height + 1,
                    f'tab={tab} viewport={width}x{height}',
                )
            check(f"{name}: scaled layout has no page errors", not errors, "; ".join(errors[:2]))
        finally:
            context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--headed", action="store_true")
    args = parser.parse_args()

    results.clear()
    with sync_playwright() as p:
        browser = launch_browser(p, headless=not args.headed)
        try:
            run_desktop_start_flow(browser)
            run_arm_integration(browser)
            run_missing_start_api(browser)
            run_mobile_layout(browser)
            run_scaled_mobile_layout(browser)
        finally:
            browser.close()

    passed = sum(1 for _, ok, _ in results if ok)
    total = len(results)
    print(f"\nSUMMARY: {passed}/{total} checks passed")
    if passed != total:
        for name, ok, detail in results:
            if not ok:
                print(f"FAILED: {name} :: {detail}")
        sys.exit(1)


if __name__ == "__main__":
    main()
