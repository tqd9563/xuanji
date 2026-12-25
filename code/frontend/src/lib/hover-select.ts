/**
 * 键盘弹窗的「鼠标移到哪行选哪行」。不能用 onMouseEnter:弹窗在静止的鼠标下方弹出也会触发,
 * 选中框从初始行跳走,紧接着的 Enter 就选错了。只认指针真的移动过。
 */
export const onHoverMove = (select: () => void) => (e: { movementX: number; movementY: number }) => {
  if (e.movementX || e.movementY) select();
};
