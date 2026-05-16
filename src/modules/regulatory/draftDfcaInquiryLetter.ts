import type { PipelineRowView } from '@/lib/regulatoryPipelineTypes'

/** Short DFCA status inquiry per 2018 Guidelines timelines. */
export function draftDfcaInquiryLetter(product: PipelineRowView): string {
  const today = new Date().toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  return `Republic of South Sudan
Ministry of Health
Drug and Food Control Authority (DFCA)
Juba

${today}

The Director General
Drug and Food Control Authority
Ministry of Health
Republic of South Sudan

Dear Director General,

RE: STATUS UPDATE REQUEST — ${product.brandName.toUpperCase()}

Regarding the application for ${product.genericName} submitted on ${product.submissionDateDisplay} by ${product.manufacturer}, we kindly request a status update under the 2018 Guidelines timelines, including confirmation of any outstanding Annex II or CTD module queries and an indicative date for Committee review.

Product: ${product.brandName}
Dossier: ${product.dossierFolder}
Days since submission: ${product.daysSinceSubmission}

We remain available to respond within five (5) working days to any clarification request.

Respectfully,

_______________________________
Authorized Signatory
Hayat Pharma Co. Ltd.
Local Technical Representative
`
}
