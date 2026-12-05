export function revealHeatmapRange(scroller, left, right) {
  const viewport = scroller.getBoundingClientRect();
  const visibleLeft = viewport.left + 4;
  const visibleRight = viewport.left + scroller.clientWidth - 4;

  if (left < visibleLeft) {
    scroller.scrollLeft += left - visibleLeft;
  } else if (right > visibleRight) {
    scroller.scrollLeft += right - visibleRight;
  }
}

export function formatMessageCount(count) {
  return `${count.toLocaleString()} ${count === 1 ? 'message' : 'messages'}`;
}
