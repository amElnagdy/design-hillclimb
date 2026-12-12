# Behavior pass

The council judges still images, so it never sees what happens while something is open and the world changes around it. Run this pass on everything the climb changed, after the climb stops and before shipping. A static page meets few of these rows: keep the ones its controls can meet, and tell the user which you dropped and why.

## 1. List the inputs

For each floating element (popover, menu, submenu, tooltip) and each keyboard path the climb touched, write a table: the input, then the code that reacts to it. An input with nothing reacting is a defect. A reaction with no test is a gap.

| Input | What to check while the element is open |
|---|---|
| Window resize | The element re-places itself; focus survives a layout change. |
| Pane split or divider drag | The element stays inside its pane and re-places when the pane resizes without a window resize. |
| Page zoom (real browser zoom, not CSS `zoom`) | Placement is right and nothing jitters at 90%, 110%, 125%, 150%. |
| Visual viewport (onscreen keyboard, pinch zoom) | Placement uses `window.visualViewport`; anchor edges clamp into the visible area. |
| Anchor moves or grows | Content that arrives late (an image, a data reload, a font) moves the anchor; the element follows it. |
| Ancestor scroll | The element follows or closes. |
| Its own content changes | A height-capped element re-measures; growing room lifts the cap. |
| Right-to-left and left-to-right | Side, anchoring edge, chevrons, and arrow keys mirror. |
| Keyboard only | Open, arrows, Enter, Escape, Tab and Shift+Tab, focus returns to the trigger, focus is always visible. |
| Pointer versus keyboard activation | A keyboard "click" (`event.detail === 0`) behaves; a double click does not act twice. |
| Text composition (IME) | Enter and Escape during composition stay with the text field. |
| Failure and slowness | A rejected action shows its error in view; a slow load keeps the element usable; retry works. |
| State changes while open | Data updates mid-search, the selected item is removed, the selection changes elsewhere. |

## 2. Prefer a library to hand-written placement

Before writing placement code, check whether a maintained positioning library covers the case (Floating UI's `autoUpdate`, `flip`, `shift`, `size`). One call observes the anchor, the floating element, and their scrolling and resizing ancestors. Hand-write placement only with a reason you can state, and then cover every row above.

## 3. Test where layout exists

A DOM emulator such as jsdom has no layout: a test over a stubbed `getBoundingClientRect` shows only the case you imagined. Give each row either a unit test whose stubs change the input while the element is open, or a check in a real browser. Confirm each test fails with its fix removed; a test that never failed has not shown anything.

## 4. Get a second reader

Have a model that did not write the change review the final diff for defects, the same reason the council exists. Fix what it finds that is real and run it once more after the last fix.
