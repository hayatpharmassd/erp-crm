import { useState, useEffect, useCallback } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'
import { useSettingsStore, type ModulesEnabled } from '../../store/useSettingsStore'
import {
  mergeModulesDraft,
  leafKeysForDomain,
  type ModuleToggleKey,
  type DomainKey,
} from './moduleConfig'
import type { Json } from '../../types/database'
import { normalizeIndustryType } from '../industry/resolveIndustry'
import type { IndustryType } from '../industry/types'

export function useSystemSettingsQuery() {
  return useQuery({
    queryKey: queryKeys.systemSettings.all(),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('system_settings')
        .select('*')
        .eq('id', 1)
        .single()
      if (error) throw error
      return data
    },
  })
}

export function useSystemSettingsForm() {
  const { data: settings, isLoading } = useSystemSettingsQuery()
  const { setModulesEnabled, setIndustryType, setExpenseApprovalThreshold } = useSettingsStore()

  const [draft, setDraft] = useState<ModulesEnabled>(() => mergeModulesDraft(null))
  const [industryType, setIndustryTypeDraft] = useState<IndustryType>('WHOLESALE')
  const [companyName, setCompanyName] = useState('')
  const [expenseThreshold, setExpenseThreshold] = useState('500')

  useEffect(() => {
    if (!settings) return
    const m = mergeModulesDraft(settings.modules_enabled as ModulesEnabled)
    const row = settings as { industry_type?: string | null }
    const resolved =
      normalizeIndustryType(row.industry_type) ??
      normalizeIndustryType(m.industry_type) ??
      'WHOLESALE'
    queueMicrotask(() => {
      setDraft(m)
      setIndustryTypeDraft(resolved)
      setCompanyName((m.company_name as string) ?? '')
      setExpenseThreshold(String(settings.expense_approval_threshold_usd ?? 500))
    })
  }, [settings])

  const mutation = useMutation({
    mutationFn: async (payload: {
      modules: ModulesEnabled
      industry_type: IndustryType
      expense_approval_threshold_usd: number
    }) => {
      const { error } = await supabase
        .from('system_settings')
        .update({
          modules_enabled: payload.modules as unknown as Json,
          industry_type: payload.industry_type,
          expense_approval_threshold_usd: payload.expense_approval_threshold_usd,
        })
        .eq('id', 1)
      if (error) throw error
    },
    onSuccess: (_data, payload) => {
      setModulesEnabled(payload.modules, payload.industry_type)
      setIndustryType(payload.industry_type)
      setExpenseApprovalThreshold(payload.expense_approval_threshold_usd)
      queryClient.invalidateQueries({ queryKey: queryKeys.systemSettings.all() })
      toast.success('Settings saved.')
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : 'Failed to save settings')
    },
  })

  const toggleModule = useCallback((key: ModuleToggleKey, enabled: boolean) => {
    setDraft((prev) => ({ ...prev, [key]: enabled }))
  }, [])

  const toggleDomain = useCallback((domain: DomainKey, enabled: boolean) => {
    setDraft((prev) => {
      const next = { ...prev, [domain]: enabled }
      for (const leaf of leafKeysForDomain(domain)) {
        next[leaf] = enabled
      }
      return next
    })
  }, [])

  const setGroupEnabled = useCallback((keys: ModuleToggleKey[], enabled: boolean) => {
    setDraft((prev) => {
      const next = { ...prev }
      for (const key of keys) {
        next[key] = enabled
      }
      return next
    })
  }, [])

  const setBusinessMode = useCallback((next: IndustryType) => {
    setIndustryTypeDraft(next)
    setDraft((prev) => {
      const updated: ModulesEnabled = { ...prev, industry_type: next }
      if (next === 'PHARMA') {
        updated.pharma = true
      }
      return updated
    })
  }, [])

  const save = useCallback(() => {
    const threshold = parseFloat(expenseThreshold)
    const modules: ModulesEnabled = {
      ...draft,
      company_name: companyName.trim() || undefined,
      industry_type: industryType,
    }
    mutation.mutate({
      modules,
      industry_type: industryType,
      expense_approval_threshold_usd: Number.isFinite(threshold) && threshold >= 0 ? threshold : 500,
    })
  }, [draft, industryType, companyName, expenseThreshold, mutation])

  return {
    draft,
    industryType,
    setBusinessMode,
    companyName,
    setCompanyName,
    expenseThreshold,
    setExpenseThreshold,
    toggleModule,
    toggleDomain,
    setGroupEnabled,
    save,
    isLoading,
    isSaving: mutation.isPending,
    error: mutation.error,
  }
}

export function isDomainMasterOn(draft: ModulesEnabled, domain: DomainKey): boolean {
  return draft[domain] !== false
}

export function domainChildSummary(draft: ModulesEnabled, domain: DomainKey): { on: number; total: number } {
  const leaves = leafKeysForDomain(domain)
  const on = leaves.filter((k) => draft[k] !== false && draft[domain] !== false).length
  return { on, total: leaves.length }
}
