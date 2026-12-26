/**
 * Shortens text without leaving half of an emoji at the end.
 * @param {string} value
 * @param {number} maxLength
 */
export function truncateText(value, maxLength) {
  return value.slice(0, maxLength).replace(/[\uD800-\uDBFF]$/, "");
}

/**
 * False for text made only of spaces, invisible characters or symbols.
 * @param {string} value
 */
export function hasLetterOrNumber(value) {
  return /[\p{L}\p{N}]/u.test(value);
}
