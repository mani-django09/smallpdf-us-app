// USD subscription prices. Rupiah estimates are rounded from Dodo's ID checkout preview.
// The live exchange rate at checkout determines the actual IDR amount.
export const USD_PRICES_ID = {
  starter: { monthly: 1.99, yearly: 19.99 },
  pro: { monthly: 3.99, yearly: 39.99 },
}

export const IDR_PRICES = {
  starter: { monthly: 38000, yearly: 383000 },
  pro: { monthly: 76000, yearly: 766000 },
}

export function rupiahEstimate(amount) {
  return '≈ Rp ' + amount.toLocaleString('id-ID')
}
