import type { PipelineRowView } from '@/lib/regulatoryPipelineTypes'

export function draftDfcaFollowUpLetter(product: PipelineRowView): string {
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
Juba

Dear Director General,

RE: FOLLOW-UP ON MARKETING AUTHORIZATION APPLICATION — ${product.brandName.toUpperCase()} (${product.genericName}) — UNRESOLVED REVIEW EXCEEDING REGULATORY TIMELINES

I write on behalf of Hayat Pharma Co. Ltd., local technical representative for ${product.manufacturer}, regarding the above-referenced dossier submitted on ${product.submissionDateDisplay} for registration / renewal in South Sudan.

Product particulars:
  • Trade name: ${product.brandName}
  • Generic name: ${product.genericName}
  • Manufacturer: ${product.manufacturer}
  • Country of origin: ${product.country}
  • Dossier reference: ${product.dossierFolder}

Our records indicate that more than eighteen (18) months have elapsed since submission without a final decision on marketing authorization. This period exceeds the review expectations set out in the DFCA Draft Guidelines (2018), including provisions on timely processing of complete applications and communication of deficiencies within reasonable timeframes.

We respectfully request:
  1. Written confirmation of the current regulatory status of this application;
  2. Identification of any outstanding documentation or queries under Annex II and related CTD modules;
  3. An indicative date for completion of scientific review and Committee consideration; and
  4. Guidance on whether interim importation or bridging supply mechanisms may apply, consistent with public health needs and the Authority’s 2018 Draft Guidelines.

Hayat Pharma remains committed to full compliance with South Sudan pharmaceutical legislation and stands ready to respond within five (5) working days to any clarification request.

We would appreciate the opportunity to brief your office at the earliest convenience.

Respectfully submitted,

_______________________________
Authorized Signatory
Hayat Pharma Co. Ltd.
Local Technical Representative
Email: info@hayatpharmassd.com
Tel: +211 920 989 925

cc: Department of Marketing Authorization, DFCA
cc: ${product.manufacturer}
`
}
