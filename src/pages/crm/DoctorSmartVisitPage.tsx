import HifeCrmGate from '../../modules/hife/HifeCrmGate'
import FieldDayOdometerGate from '@/modules/governance/FieldDayOdometerGate'
import DoctorVisitWizard from '../../modules/hife/commercial/DoctorVisitWizard'

export default function DoctorSmartVisitPage() {
  return (
    <HifeCrmGate>
      <FieldDayOdometerGate>
        <DoctorVisitWizard />
      </FieldDayOdometerGate>
    </HifeCrmGate>
  )
}
