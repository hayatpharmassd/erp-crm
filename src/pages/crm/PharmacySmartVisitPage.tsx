import HifeCrmGate from '../../modules/hife/HifeCrmGate'
import FieldDayOdometerGate from '@/modules/governance/FieldDayOdometerGate'
import PharmacyVisitWizard from '../../modules/hife/commercial/PharmacyVisitWizard'

export default function PharmacySmartVisitPage() {
  return (
    <HifeCrmGate>
      <FieldDayOdometerGate>
        <PharmacyVisitWizard />
      </FieldDayOdometerGate>
    </HifeCrmGate>
  )
}
