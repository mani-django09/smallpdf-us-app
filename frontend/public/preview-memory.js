// One named worker per random selection. Only the source files are handed
// across a reload. Passwords, edit history and signatures stay in the page.
let selection
let expiry
self.onconnect = ({ ports: [port] }) => {
  port.onmessage = ({ data }) => {
    if (data.action === 'save') {
      selection = data.selection
      clearTimeout(expiry)
      expiry = setTimeout(() => { selection = null }, 3600000)
    }
    if (data.action === 'clear') {
      selection = null
      clearTimeout(expiry)
    }
    port.postMessage(data.action === 'read' ? selection : true)
  }
}
