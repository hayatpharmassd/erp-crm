import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import Modal from '../../components/ui/Modal'
import { supabase } from '../../lib/supabase'
import { queryClient } from '../../lib/queryClient'
import { queryKeys } from '../../lib/queryKeys'

interface Props { onClose: () => void }

const TYPES = ['retail', 'wholesale', 'employee', 'clinic', 'other'] as const

export default function AddCustomerModal({ onClose }: Props) {
  const [name,    setName]    = useState('')
  const [contact, setContact] = useState('')
  const [location, setLocation] = useState('')
  const [type,    setType]    = useState<typeof TYPES[number]>('retail')
  const [notes,   setNotes]   = useState('')

  const mutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from('customers').insert({
        name:           name.trim(),
        contact_number: contact.trim() || null,
        location:       location.trim() || null,
        customer_type:  type,
        notes:          notes.trim() || null,
      })
      if (error) throw error
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.outstanding() })
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.all() })
      toast.success('Customer added.')
      onClose()
    },
  })

  return (
    <Modal
      title="Add Customer"
      onClose={onClose}
      footer={
        <>
          <button onClick={onClose} className="rounded-lg border border-gray-300 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50">
            Cancel
          </button>
          <button
            onClick={() => mutation.mutate()}
            disabled={!name.trim() || mutation.isPending}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {mutation.isPending ? 'Saving…' : 'Add Customer'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Customer Name *</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. JERVACE PHARMACY"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Type</label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as typeof TYPES[number])}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          >
            {TYPES.map((t) => (
              <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Contact Number</label>
          <input
            type="text"
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            placeholder="e.g. 0923333866"
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Location</label>
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:border-blue-500"
          />
        </div>
        {mutation.error && (
          <p className="rounded bg-red-50 px-3 py-2 text-sm text-red-600">{String(mutation.error)}</p>
        )}
      </div>
    </Modal>
  )
}
