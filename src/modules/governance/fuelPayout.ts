import type { Profile } from '@/types'
import type { Database } from '@/types/database'

export type RepVehicleType = Database['public']['Enums']['rep_vehicle_type']

type FuelSalaryFlag = Profile | { fuel_included_in_salary?: boolean | null }

/** Weekly performance fuel USD from Rome vehicle type (Car / Motorbike). */
export function weeklyPerformanceFuelUsd(vehicleType: RepVehicleType | null | undefined): number | null {
  if (vehicleType === 'car') return 50
  if (vehicleType === 'motorbike') return 15
  return null
}

/** Hide weekly performance fuel + integrity fuel voucher when fuel is bundled into salary. */
export function fuelIncludedInSalary(profile: FuelSalaryFlag | null | undefined): boolean {
  return !!(profile?.fuel_included_in_salary)
}
