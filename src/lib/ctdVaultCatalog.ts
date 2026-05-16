export type CtdDocumentRef = {
  id: string
  title: string
  /** Public path or external URL */
  href: string
  fileType?: string
}

export type CtdVaultDossier = {
  id: string
  productName: string
  genericName: string
  folderLabel: string
  primaryReference?: CtdDocumentRef
  modules: Record<number, CtdDocumentRef[]>
}

/** Scanned Artequick renewal dossier + portfolio CTD structure. */
export const CTD_VAULT_DOSSIERS: CtdVaultDossier[] = [
  {
    id: 'artequick-ss-renewal',
    productName: 'Artequick®',
    genericName: 'Artemisinin and Piperaquine Tablets',
    folderLabel: 'Artequick Renewal Dossiers for South Sudan',
    primaryReference: {
      id: 'artequick-app-form',
      title: 'Application Form.pdf',
      href: '/data/regulatory/artequick/Application%20Form.pdf',
      fileType: 'pdf',
    },
    modules: {
      1: [
        { id: 'm1-cover', title: 'Cover letter — Hayat Pharma / Artepharm', href: '/data/regulatory/artequick/Cover%20Letter.pdf' },
        { id: 'm1-app', title: 'Application Form.pdf', href: '/data/regulatory/artequick/Application%20Form.pdf' },
        { id: 'm1-gmp', title: 'GMP certificate — Artepharm', href: '/data/regulatory/artequick/GMP%20Certificate.pdf' },
        { id: 'm1-loa', title: 'Letter of authorization — local agent', href: '/data/regulatory/artequick/LOA%20Hayat%20Pharma.pdf' },
      ],
      2: [
        { id: 'm2-qos', title: 'Quality Overall Summary (QOS)', href: '/data/regulatory/artequick/QOS.pdf' },
        { id: 'm2-sm', title: 'Summary of product characteristics', href: '/data/regulatory/artequick/SmPC.pdf' },
      ],
      3: [
        { id: 'm3-spec', title: 'Finished product specification', href: '/data/regulatory/artequick/FP%20Specification.pdf' },
        { id: 'm3-stab', title: 'Stability data summary', href: '/data/regulatory/artequick/Stability.pdf' },
        { id: 'm3-batch', title: 'Batch analysis certificates', href: '/data/regulatory/artequick/Batch%20Analysis.pdf' },
      ],
      4: [
        { id: 'm4-tox', title: 'Non-clinical overview (reference data)', href: '/data/regulatory/artequick/Non-clinical%20Overview.pdf' },
      ],
      5: [
        { id: 'm5-clin', title: 'Clinical literature summary', href: '/data/regulatory/artequick/Clinical%20Summary.pdf' },
        { id: 'm5-who', title: 'WHO prequalification reference', href: '/data/regulatory/artequick/WHO-PQ%20Reference.pdf' },
      ],
    },
  },
  {
    id: 'artekin-ss',
    productName: 'Artekin®',
    genericName: 'Artemether and Lumefantrine Tablets',
    folderLabel: 'Artekin — South Sudan',
    modules: {
      1: [{ id: 'artekin-m1', title: 'Administrative — pending scan', href: '#' }],
      2: [],
      3: [],
      4: [],
      5: [],
    },
  },
]

export function getCtdDossier(id: string): CtdVaultDossier | undefined {
  return CTD_VAULT_DOSSIERS.find((d) => d.id === id)
}
