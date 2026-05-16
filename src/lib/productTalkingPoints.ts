export type ProductTalkingPoint = {
  index: 1 | 2 | 3
  feature: string
  benefit: string
}

export type ProductDetailingFields = {
  feature_1?: string | null
  benefit_1?: string | null
  feature_2?: string | null
  benefit_2?: string | null
  feature_3?: string | null
  benefit_3?: string | null
  regulatory_status?: string | null
}

export function productTalkingPoints(
  product: ProductDetailingFields,
): ProductTalkingPoint[] {
  const slots: Array<{ index: 1 | 2 | 3; feature: string | null | undefined; benefit: string | null | undefined }> = [
    { index: 1, feature: product.feature_1, benefit: product.benefit_1 },
    { index: 2, feature: product.feature_2, benefit: product.benefit_2 },
    { index: 3, feature: product.feature_3, benefit: product.benefit_3 },
  ]

  return slots
    .map(({ index, feature, benefit }) => ({
      index,
      feature: (feature ?? '').trim(),
      benefit: (benefit ?? '').trim(),
    }))
    .filter((row) => row.feature.length > 0 || row.benefit.length > 0)
}
