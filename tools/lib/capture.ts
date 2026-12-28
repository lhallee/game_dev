/**
 * Runs in the page: draw a few frames so that temporal effects settle, then
 * lay the last one over the canvas as an image. Headless Chromium leaves
 * WebGPU canvases out of page screenshots, and this way menus and the HUD
 * still land on top of the picture.
 *
 * Its source is sent to the page, so it can't use anything outside itself.
 */
export async function showFrame(frames: number): Promise<void> {
  const { game } = (window as any).__gf
  document.getElementById('gf-shot')?.remove()
  const canvas = document.querySelector('canvas')
  let image = ''
  for (let i = 0; i < frames; i++) {
    game.tick(1 / 60)
    if (canvas && i === frames - 1) image = canvas.toDataURL('image/png')
    await game.maybe('render')?.renderer.backend.device?.queue.onSubmittedWorkDone()
  }
  if (!canvas || !image) return
  const img = new Image()
  img.id = 'gf-shot'
  img.src = image
  img.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none'
  canvas.after(img)
  await img.decode()
}
