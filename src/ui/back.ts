/**
 * The click or tap that brings the player back to the window only resumes.
 * It never reaches the game or a button that happens to lie under it.
 */
export function onReturn(waiting: () => boolean, resume: () => void) {
  let back = -1e9,
    ours = false;
  addEventListener('focus', (e) => (back = e.timeStamp));
  const take = (e: Event) => {
    const p = e as PointerEvent;
    if (e.type === 'pointerdown' && p.isPrimary)
      // The window gets its focus just before the click arrives, or on some phones just after the tap
      ours = p.button === 0 && waiting() && (!document.hasFocus() || e.timeStamp - back < 300);
    if (!ours) return;
    e.stopImmediatePropagation();
    if (e.type === 'pointercancel') ours = false;
    if (e.type !== 'click') return;
    e.preventDefault();
    ours = false;
    resume();
  };
  for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'pointercancel', 'click']) addEventListener(t, take, true);
}
