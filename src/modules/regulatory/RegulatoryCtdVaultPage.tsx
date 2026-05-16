import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, ExternalLink, FolderTree, Star } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CTD_MODULE_LABELS } from '@/lib/regulatoryTypes'
import { CTD_VAULT_DOSSIERS, getCtdDossier, type CtdVaultDossier } from '@/lib/ctdVaultCatalog'
import { erpCardCls, erpMetricLabelCls } from '@/lib/erpTheme'
import { cn } from '@/lib/utils'

export default function RegulatoryCtdVaultPage() {
  const [selectedId, setSelectedId] = useState<string>(CTD_VAULT_DOSSIERS[0]?.id ?? '')
  const [activeModule, setActiveModule] = useState<number>(1)

  const dossier = getCtdDossier(selectedId)

  return (
    <div className="max-w-5xl mx-auto space-y-4 p-1">
      <header className={erpCardCls + ' p-5'}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold flex items-center gap-2">
              <FolderTree className="w-5 h-5 text-[#31C48D]" />
              CTD vault navigation
            </h1>
            <p className="text-sm text-[#6B7280] mt-1">
              Drill down into the five CTD modules (Admin, QOS, Quality, Non-clinical, Clinical).
            </p>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link to="/regulatory/pipeline">← Pipeline</Link>
          </Button>
        </div>
      </header>

      <div className="grid lg:grid-cols-3 gap-4 min-h-[24rem]">
        <aside className={erpCardCls + ' p-3 space-y-1'}>
          <p className={erpMetricLabelCls + ' px-2 mb-2'}>Dossiers</p>
          {CTD_VAULT_DOSSIERS.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => {
                setSelectedId(d.id)
                setActiveModule(1)
              }}
              className={cn(
                'w-full text-left rounded-lg px-3 py-2 text-sm transition-colors',
                selectedId === d.id ? 'bg-[#31C48D]/15 font-medium' : 'hover:bg-[#F7F9FB]',
              )}
            >
              {d.productName}
              <span className="block text-[10px] text-[#6B7280] truncate">{d.folderLabel}</span>
            </button>
          ))}
        </aside>

        {dossier ? (
          <DossierPanel
            dossier={dossier}
            activeModule={activeModule}
            onModuleChange={setActiveModule}
          />
        ) : null}
      </div>
    </div>
  )
}

function DossierPanel({
  dossier,
  activeModule,
  onModuleChange,
}: {
  dossier: CtdVaultDossier
  activeModule: number
  onModuleChange: (m: number) => void
}) {
  const docs = dossier.modules[activeModule] ?? []

  return (
    <div className="lg:col-span-2 space-y-4">
      <div className={erpCardCls + ' p-4'}>
        <h2 className="font-semibold">{dossier.productName}</h2>
        <p className="text-sm text-[#6B7280]">{dossier.genericName}</p>
        <p className="text-xs text-[#6B7280] mt-1">{dossier.folderLabel}</p>

        {dossier.primaryReference ? (
          <a
            href={dossier.primaryReference.href}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-4 flex items-center gap-2 rounded-lg border-2 border-[#31C48D] bg-[#31C48D]/5 px-4 py-3 text-sm font-medium text-[#1e3a5f] hover:bg-[#31C48D]/10"
          >
            <Star className="w-5 h-5 text-[#31C48D] fill-[#31C48D]" />
            Primary reference: {dossier.primaryReference.title}
            <ExternalLink className="w-4 h-4 ml-auto opacity-60" />
          </a>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-2">
        {[1, 2, 3, 4, 5].map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => onModuleChange(m)}
            className={cn(
              'text-xs px-3 py-1.5 rounded-full border transition-colors',
              activeModule === m
                ? 'bg-[#1e3a5f] text-white border-[#1e3a5f]'
                : 'bg-white border-[#E0E3E6] hover:border-[#31C48D]',
            )}
          >
            {CTD_MODULE_LABELS[m]?.replace(/^Module \d+ — /, 'M') ?? `M${m}`}
            <span className="ml-1 opacity-70">({(dossier.modules[m] ?? []).length})</span>
          </button>
        ))}
      </div>

      <div className={erpCardCls + ' p-4'}>
        <p className="text-xs font-semibold uppercase tracking-widest text-[#6B7280] mb-3">
          {CTD_MODULE_LABELS[activeModule]}
        </p>
        {docs.length === 0 ? (
          <p className="text-sm text-[#6B7280]">No documents indexed for this module yet.</p>
        ) : (
          <ul className="space-y-2">
            {docs.map((doc) => (
              <li key={doc.id}>
                <a
                  href={doc.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 text-sm text-[#1e3a5f] hover:underline py-1"
                >
                  <ChevronRight className="w-4 h-4 text-[#31C48D]" />
                  {doc.title}
                  <ExternalLink className="w-3 h-3 opacity-50" />
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
