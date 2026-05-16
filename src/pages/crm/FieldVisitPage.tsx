import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { toast } from 'sonner'
import HifeCrmGate from '../../modules/hife/HifeCrmGate'
import FieldDayOdometerGate from '@/modules/governance/FieldDayOdometerGate'
import FieldVisitForm from '../../modules/hife/FieldVisitForm'
import {
  defaultFieldVisitFormState,
  FIELD_VISIT_TYPE_LABELS,
  PRODUCT_CATEGORY_LABELS,
  type FieldVisitFormState,
  type FieldVisitType,
} from '../../modules/hife/fieldVisitTypes'
import { normalizeProductCategory, rowToFormState, useFieldVisit, useSaveFieldVisit } from '../../modules/hife/useFieldVisit'
import { useAuth } from '../../hooks/useAuth'
import { getErrorMessage } from '@/lib/utils'
import Spinner from '@/components/ui/Spinner'

const VALID_TYPES: FieldVisitType[] = ['customer', 'retailer', 'distributor', 'competitor']

export default function FieldVisitPage() {
  const { id } = useParams<{ id: string }>()
  const [search] = useSearchParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const isNew = !id || id === 'new'

  const typeParam = search.get('type') as FieldVisitType | null
  const customerId = search.get('customer_id') ?? ''

  const categoryParam = search.get('category') ?? ''

  const { data: row, isLoading } = useFieldVisit(isNew ? undefined : id)
  const save = useSaveFieldVisit()

  const [form, setForm] = useState<FieldVisitFormState>(() => {
    const t = typeParam && VALID_TYPES.includes(typeParam) ? typeParam : 'retailer'
    const pc = normalizeProductCategory(categoryParam)
    return defaultFieldVisitFormState(t, { customer_id: customerId, product_category: pc })
  })

  useEffect(() => {
    if (row) setForm(rowToFormState(row))
  }, [row])

  async function handleSubmit() {
    try {
      const savedId = await save.mutateAsync({
        id: isNew ? undefined : id,
        state: form,
        userId: user?.id ?? null,
      })
      toast.success(isNew ? 'Field visit saved.' : 'Field visit updated.')
      navigate(`/crm/field-visits/${savedId}`)
    } catch (e) {
      toast.error(getErrorMessage(e))
    }
  }

  const title = isNew
    ? `New field visit — ${FIELD_VISIT_TYPE_LABELS[form.visit_type]}`
    : `Field visit — ${FIELD_VISIT_TYPE_LABELS[form.visit_type]}`

  return (
    <HifeCrmGate>
      <FieldDayOdometerGate>
      <div className="space-y-6 max-w-3xl">
        <Link
          to="/crm/field-visits"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="w-4 h-4" />
          Field visits
        </Link>

        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground mt-1">
            {PRODUCT_CATEGORY_LABELS[form.product_category]} · sections A–F (HIFE market research template).
          </p>
        </div>

        {!isNew && isLoading ? (
          <div className="flex justify-center py-12">
            <Spinner size="md" />
          </div>
        ) : (
          <FieldVisitForm
            value={form}
            onChange={setForm}
            onSubmit={handleSubmit}
            pending={save.isPending}
            submitLabel={isNew ? 'Save field visit' : 'Update field visit'}
            allowTypeChange={isNew}
          />
        )}
      </div>
      </FieldDayOdometerGate>
    </HifeCrmGate>
  )
}
