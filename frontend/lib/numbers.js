export function normalizeDigits(value) {
  return value.replace(/[०-९]/g, digit => String(digit.charCodeAt(0) - 0x0966))
}

export function searchText(value) {
  return normalizeDigits(value).replace(/के\s*बी/g, 'KB').replace(/(\d)\s+(kb|mb)/gi, '$1$2')
}
