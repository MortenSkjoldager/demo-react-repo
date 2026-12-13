// Development-only live reload. The dev server sends a `reload` event over
// Server-Sent Events whenever a watched file changes.
const events = new EventSource('/__reload')

events.addEventListener('reload', () => {
  window.location.reload()
})
