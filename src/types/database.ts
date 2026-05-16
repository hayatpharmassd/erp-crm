export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      accounts: {
        Row: {
          balance: number
          created_at: string
          currency: Database["public"]["Enums"]["currency"]
          id: string
          is_active: boolean
          is_system: boolean
          name: string
          type: Database["public"]["Enums"]["account_type"]
        }
        Insert: {
          balance?: number
          created_at?: string
          currency?: Database["public"]["Enums"]["currency"]
          id?: string
          is_active?: boolean
          is_system?: boolean
          name: string
          type: Database["public"]["Enums"]["account_type"]
        }
        Update: {
          balance?: number
          created_at?: string
          currency?: Database["public"]["Enums"]["currency"]
          id?: string
          is_active?: boolean
          is_system?: boolean
          name?: string
          type?: Database["public"]["Enums"]["account_type"]
        }
        Relationships: []
      }
      advance_requests: {
        Row: {
          admin_override: boolean
          amount: number
          auto_approved: boolean
          created_at: string
          currency: Database["public"]["Enums"]["currency"]
          employee_id: string
          id: string
          reason: string | null
          repayment_month: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: Database["public"]["Enums"]["advance_request_status"]
          trust_score: number
          updated_at: string
        }
        Insert: {
          admin_override?: boolean
          amount: number
          auto_approved?: boolean
          created_at?: string
          currency: Database["public"]["Enums"]["currency"]
          employee_id: string
          id?: string
          reason?: string | null
          repayment_month: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["advance_request_status"]
          trust_score?: number
          updated_at?: string
        }
        Update: {
          admin_override?: boolean
          amount?: number
          auto_approved?: boolean
          created_at?: string
          currency?: Database["public"]["Enums"]["currency"]
          employee_id?: string
          id?: string
          reason?: string | null
          repayment_month?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: Database["public"]["Enums"]["advance_request_status"]
          trust_score?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "advance_requests_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "advance_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      assets: {
        Row: {
          category: string | null
          created_at: string
          currency: Database["public"]["Enums"]["currency"]
          current_value: number
          deleted_at: string | null
          deleted_by: string | null
          depreciation_rate: number
          id: string
          is_active: boolean
          name: string
          notes: string | null
          purchase_date: string | null
          purchase_value: number
        }
        Insert: {
          category?: string | null
          created_at?: string
          currency?: Database["public"]["Enums"]["currency"]
          current_value?: number
          deleted_at?: string | null
          deleted_by?: string | null
          depreciation_rate?: number
          id?: string
          is_active?: boolean
          name: string
          notes?: string | null
          purchase_date?: string | null
          purchase_value?: number
        }
        Update: {
          category?: string | null
          created_at?: string
          currency?: Database["public"]["Enums"]["currency"]
          current_value?: number
          deleted_at?: string | null
          deleted_by?: string | null
          depreciation_rate?: number
          id?: string
          is_active?: boolean
          name?: string
          notes?: string | null
          purchase_date?: string | null
          purchase_value?: number
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: Database["public"]["Enums"]["audit_action"]
          checksum: string | null
          device_fingerprint: string | null
          field_changes: Json | null
          geo_location: Json | null
          id: string
          ip_address: string | null
          log_hash: string | null
          module: Database["public"]["Enums"]["audit_module"] | null
          new_data: Json | null
          old_data: Json | null
          original_user_id: string | null
          payload_after: Json | null
          payload_before: Json | null
          performed_at: string
          performed_by: string | null
          prev_log_hash: string | null
          record_count: number | null
          record_id: string
          request_correlation_id: string | null
          resource_label: string | null
          session_id: string | null
          severity_level: Database["public"]["Enums"]["audit_severity"]
          source_ip: string | null
          table_name: string
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          action: Database["public"]["Enums"]["audit_action"]
          checksum?: string | null
          device_fingerprint?: string | null
          field_changes?: Json | null
          geo_location?: Json | null
          id?: string
          ip_address?: string | null
          log_hash?: string | null
          module?: Database["public"]["Enums"]["audit_module"] | null
          new_data?: Json | null
          old_data?: Json | null
          original_user_id?: string | null
          payload_after?: Json | null
          payload_before?: Json | null
          performed_at?: string
          performed_by?: string | null
          prev_log_hash?: string | null
          record_count?: number | null
          record_id: string
          request_correlation_id?: string | null
          resource_label?: string | null
          session_id?: string | null
          severity_level?: Database["public"]["Enums"]["audit_severity"]
          source_ip?: string | null
          table_name: string
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          action?: Database["public"]["Enums"]["audit_action"]
          checksum?: string | null
          device_fingerprint?: string | null
          field_changes?: Json | null
          geo_location?: Json | null
          id?: string
          ip_address?: string | null
          log_hash?: string | null
          module?: Database["public"]["Enums"]["audit_module"] | null
          new_data?: Json | null
          old_data?: Json | null
          original_user_id?: string | null
          payload_after?: Json | null
          payload_before?: Json | null
          performed_at?: string
          performed_by?: string | null
          prev_log_hash?: string | null
          record_count?: number | null
          record_id?: string
          request_correlation_id?: string | null
          resource_label?: string | null
          session_id?: string | null
          severity_level?: Database["public"]["Enums"]["audit_severity"]
          source_ip?: string | null
          table_name?: string
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      cashbook_entries: {
        Row: {
          amount_in: number
          amount_out: number
          balance: number
          corrected: boolean
          correction_reason: string | null
          created_at: string | null
          created_by: string | null
          date: string
          deleted_at: string | null
          deleted_by: string | null
          description: string
          forex_rate_used: number | null
          id: string
          ledger_type: string
          source: string | null
          source_id: string | null
          usd_equivalent: number | null
        }
        Insert: {
          amount_in?: number
          amount_out?: number
          balance?: number
          corrected?: boolean
          correction_reason?: string | null
          created_at?: string | null
          created_by?: string | null
          date: string
          deleted_at?: string | null
          deleted_by?: string | null
          description: string
          forex_rate_used?: number | null
          id?: string
          ledger_type: string
          source?: string | null
          source_id?: string | null
          usd_equivalent?: number | null
        }
        Update: {
          amount_in?: number
          amount_out?: number
          balance?: number
          corrected?: boolean
          correction_reason?: string | null
          created_at?: string | null
          created_by?: string | null
          date?: string
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string
          forex_rate_used?: number | null
          id?: string
          ledger_type?: string
          source?: string | null
          source_id?: string | null
          usd_equivalent?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "cashbook_entries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      custody_balances: {
        Row: {
          balance: number
          currency: string
          id: string
          last_updated: string | null
          profile_id: string
        }
        Insert: {
          balance?: number
          currency: string
          id?: string
          last_updated?: string | null
          profile_id: string
        }
        Update: {
          balance?: number
          currency?: string
          id?: string
          last_updated?: string | null
          profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custody_balances_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      custody_submissions: {
        Row: {
          amount_ssp: number
          amount_usd: number
          confirmed_at: string | null
          confirmed_by: string | null
          created_at: string | null
          discrepancy_note: string | null
          expected_ssp: number
          expected_usd: number
          from_profile_id: string
          id: string
          notes: string | null
          status: string
          submission_date: string
          to_profile_id: string
        }
        Insert: {
          amount_ssp?: number
          amount_usd?: number
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string | null
          discrepancy_note?: string | null
          expected_ssp?: number
          expected_usd?: number
          from_profile_id: string
          id?: string
          notes?: string | null
          status?: string
          submission_date?: string
          to_profile_id: string
        }
        Update: {
          amount_ssp?: number
          amount_usd?: number
          confirmed_at?: string | null
          confirmed_by?: string | null
          created_at?: string | null
          discrepancy_note?: string | null
          expected_ssp?: number
          expected_usd?: number
          from_profile_id?: string
          id?: string
          notes?: string | null
          status?: string
          submission_date?: string
          to_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custody_submissions_confirmed_by_fkey"
            columns: ["confirmed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custody_submissions_from_profile_id_fkey"
            columns: ["from_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custody_submissions_to_profile_id_fkey"
            columns: ["to_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          academic_pride: number | null
          address_line: string | null
          assigned_mr_employee_id: string | null
          assigned_sr_employee_id: string | null
          city: string | null
          contact_number: string | null
          created_at: string
          crm_status: string
          customer_type: string
          deleted_at: string | null
          deleted_by: string | null
          erp_reference: string | null
          gps_radius_meters: number | null
          gps_verified_at: string | null
          gps_verified_by: string | null
          hife_external_code: string | null
          hustle_index: number | null
          id: string
          integrity_score: number | null
          is_active: boolean
          latitude: number | null
          location: string | null
          longitude: number | null
          name: string
          notes: string | null
          penetration_checklist: Json
          penetration_completed_at: string | null
          penetration_completed_by: string | null
          penetration_go_no_go: string | null
          penetration_research_notes: string | null
          psychographics_updated_at: string | null
          psychographics_updated_by: string | null
          source_clinic_customer_id: string | null
          territory_zone: string | null
          territory_segment: Database["public"]["Enums"]["crm_territory_segment"] | null
          updated_at: string
        }
        Insert: {
          contact_number?: string | null
          created_at?: string
          customer_type?: string
          erp_reference?: string | null
          id?: string
          is_active?: boolean
          location?: string | null
          name: string
          notes?: string | null
        }
        Update: {
          contact_number?: string | null
          created_at?: string
          customer_type?: string
          erp_reference?: string | null
          id?: string
          is_active?: boolean
          location?: string | null
          name?: string
          notes?: string | null
        }
        Relationships: []
      }
      document_vault: {
        Row: {
          created_at: string
          document_type: Database["public"]["Enums"]["document_vault_type"]
          document_url: string
          employee_id: string
          expiry_date: string | null
          id: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          document_type: Database["public"]["Enums"]["document_vault_type"]
          document_url: string
          employee_id: string
          expiry_date?: string | null
          id?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          document_type?: Database["public"]["Enums"]["document_vault_type"]
          document_url?: string
          employee_id?: string
          expiry_date?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "document_vault_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      daily_collections: {
        Row: {
          confirmed_by: string | null
          created_at: string
          date: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          net_sales_usd: number
          notes: string | null
          rate_used: number
          ssp_equivalent: number
          status: Database["public"]["Enums"]["daily_collection_status"]
          submitted_by: string | null
          submitted_ssp: number
          submitted_usd: number
        }
        Insert: {
          confirmed_by?: string | null
          created_at?: string
          date: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          net_sales_usd?: number
          notes?: string | null
          rate_used: number
          ssp_equivalent?: number
          status?: Database["public"]["Enums"]["daily_collection_status"]
          submitted_by?: string | null
          submitted_ssp?: number
          submitted_usd?: number
        }
        Update: {
          confirmed_by?: string | null
          created_at?: string
          date?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          net_sales_usd?: number
          notes?: string | null
          rate_used?: number
          ssp_equivalent?: number
          status?: Database["public"]["Enums"]["daily_collection_status"]
          submitted_by?: string | null
          submitted_ssp?: number
          submitted_usd?: number
        }
        Relationships: []
      }
      due_collections: {
        Row: {
          amount_ssp: number
          amount_usd: number
          collected_by: string | null
          collection_type: string | null
          collector_role: Database["public"]["Enums"]["app_role"] | null
          created_at: string
          customer_id: string | null
          customer_name: string
          date: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          invoice_payment_id: string | null
          notes: string | null
          outstanding_usd: number
          status: Database["public"]["Enums"]["due_collection_status"]
        }
        Insert: {
          amount_ssp?: number
          amount_usd?: number
          collected_by?: string | null
          collection_type?: string | null
          collector_role?: Database["public"]["Enums"]["app_role"] | null
          created_at?: string
          customer_id?: string | null
          customer_name: string
          date: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          invoice_payment_id?: string | null
          notes?: string | null
          outstanding_usd?: number
          status?: Database["public"]["Enums"]["due_collection_status"]
        }
        Update: {
          amount_ssp?: number
          amount_usd?: number
          collected_by?: string | null
          collection_type?: string | null
          collector_role?: Database["public"]["Enums"]["app_role"] | null
          created_at?: string
          customer_id?: string | null
          customer_name?: string
          date?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          invoice_payment_id?: string | null
          notes?: string | null
          outstanding_usd?: number
          status?: Database["public"]["Enums"]["due_collection_status"]
        }
        Relationships: []
      }
      employees: {
        Row: {
          created_at: string
          currency: Database["public"]["Enums"]["currency"]
          deleted_at: string | null
          deleted_by: string | null
          department: string | null
          email: string | null
          full_name: string
          hire_date: string | null
          id: string
          is_active: boolean
          termination_date: string | null
          other_deductions: number
          other_deductions_label: string
          phone: string | null
          position: string | null
          profile_id: string | null
          remaining_leave_days: number
          salary_ssp: number
          salary_usd: number
          savings_payable_id: string | null
          tax_percentage: number
          total_leave_days: number
          base_salary: number | null
          commercial_onboarding_start_date: string | null
          commercial_onboarding_completed_at: string | null
          commercial_onboarding_phase_override: number | null
        }
        Insert: {
          created_at?: string
          currency?: Database["public"]["Enums"]["currency"]
          deleted_at?: string | null
          deleted_by?: string | null
          department?: string | null
          email?: string | null
          full_name: string
          hire_date?: string | null
          id?: string
          is_active?: boolean
          termination_date?: string | null
          other_deductions?: number
          other_deductions_label?: string
          phone?: string | null
          position?: string | null
          profile_id?: string | null
          remaining_leave_days?: number
          salary_ssp?: number
          salary_usd?: number
          savings_payable_id?: string | null
          tax_percentage?: number
          total_leave_days?: number
          base_salary?: number | null
          commercial_onboarding_start_date?: string | null
          commercial_onboarding_completed_at?: string | null
          commercial_onboarding_phase_override?: number | null
        }
        Update: {
          created_at?: string
          currency?: Database["public"]["Enums"]["currency"]
          deleted_at?: string | null
          deleted_by?: string | null
          department?: string | null
          email?: string | null
          full_name?: string
          hire_date?: string | null
          id?: string
          is_active?: boolean
          termination_date?: string | null
          other_deductions?: number
          other_deductions_label?: string
          phone?: string | null
          position?: string | null
          profile_id?: string | null
          remaining_leave_days?: number
          salary_ssp?: number
          salary_usd?: number
          savings_payable_id?: string | null
          tax_percentage?: number
          total_leave_days?: number
          base_salary?: number | null
          commercial_onboarding_start_date?: string | null
          commercial_onboarding_completed_at?: string | null
          commercial_onboarding_phase_override?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "employees_savings_payable_id_fkey"
            columns: ["savings_payable_id"]
            isOneToOne: false
            referencedRelation: "payables"
            referencedColumns: ["id"]
          },
        ]
      }
      expenses: {
        Row: {
          account_id: string | null
          amount: number
          approved_at: string | null
          approved_by: string | null
          category: string | null
          created_at: string
          currency: Database["public"]["Enums"]["currency"]
          date: string
          debit_account_id: string | null
          deleted_at: string | null
          deleted_by: string | null
          description: string
          entry_kind: string
          id: string
          notes: string | null
          paid_at: string | null
          paid_by: string | null
          receipt_url: string | null
          status: Database["public"]["Enums"]["expense_status"]
          submitted_by: string | null
        }
        Insert: {
          account_id?: string | null
          amount: number
          approved_at?: string | null
          approved_by?: string | null
          category?: string | null
          created_at?: string
          currency?: Database["public"]["Enums"]["currency"]
          date?: string
          debit_account_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          description: string
          entry_kind?: string
          id?: string
          notes?: string | null
          paid_at?: string | null
          paid_by?: string | null
          receipt_url?: string | null
          status?: Database["public"]["Enums"]["expense_status"]
          submitted_by?: string | null
        }
        Update: {
          account_id?: string | null
          amount?: number
          approved_at?: string | null
          approved_by?: string | null
          category?: string | null
          created_at?: string
          currency?: Database["public"]["Enums"]["currency"]
          date?: string
          debit_account_id?: string | null
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string
          entry_kind?: string
          id?: string
          notes?: string | null
          paid_at?: string | null
          paid_by?: string | null
          receipt_url?: string | null
          status?: Database["public"]["Enums"]["expense_status"]
          submitted_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "expenses_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "expenses_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "v_pl_detail"
            referencedColumns: ["account_id"]
          },
        ]
      }
      field_start_day_logs: {
        Row: {
          id: string
          profile_id: string
          plan_date: string
          vehicle_id: string | null
          odometer_reading: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          plan_date: string
          vehicle_id?: string | null
          odometer_reading: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          plan_date?: string
          vehicle_id?: string | null
          odometer_reading?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "field_start_day_logs_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "field_start_day_logs_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "fleet_vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      vehicle_logs: {
        Row: {
          id: string
          profile_id: string
          vehicle_id: string | null
          plan_date: string
          odometer_reading: number
          logged_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          vehicle_id?: string | null
          plan_date: string
          odometer_reading: number
          logged_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          vehicle_id?: string | null
          plan_date?: string
          odometer_reading?: number
          logged_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "vehicle_logs_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vehicle_logs_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "fleet_vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      fleet_asset_audits: {
        Row: {
          id: string
          fleet_asset_id: string
          manager_profile_id: string
          photo_base64: string
          new_expiry_date: string
          note: string | null
          created_at: string
        }
        Insert: {
          id?: string
          fleet_asset_id: string
          manager_profile_id: string
          photo_base64: string
          new_expiry_date: string
          note?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          fleet_asset_id?: string
          manager_profile_id?: string
          photo_base64?: string
          new_expiry_date?: string
          note?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fleet_asset_audits_fleet_asset_id_fkey"
            columns: ["fleet_asset_id"]
            isOneToOne: false
            referencedRelation: "fleet_assets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fleet_asset_audits_manager_profile_id_fkey"
            columns: ["manager_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      fleet_assets: {
        Row: {
          id: string
          vehicle_id: string
          asset_kind: string
          label: string | null
          expiry_date: string
          notes: string | null
          created_at: string
          updated_at: string
          insurance_expiry: string | null
          sticker_expiry: string | null
          fire_extinguisher_expiry: string | null
          last_service_km: number | null
        }
        Insert: {
          id?: string
          vehicle_id: string
          asset_kind: string
          label?: string | null
          expiry_date: string
          notes?: string | null
          created_at?: string
          updated_at?: string
          insurance_expiry?: string | null
          sticker_expiry?: string | null
          fire_extinguisher_expiry?: string | null
          last_service_km?: number | null
        }
        Update: {
          id?: string
          vehicle_id?: string
          asset_kind?: string
          label?: string | null
          expiry_date?: string
          notes?: string | null
          created_at?: string
          updated_at?: string
          insurance_expiry?: string | null
          sticker_expiry?: string | null
          fire_extinguisher_expiry?: string | null
          last_service_km?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "fleet_assets_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "fleet_vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      fuel_advances: {
        Row: {
          id: string
          profile_id: string
          week_start_date: string
          amount_usd: number
          rep_track: string
          visit_count_snapshot: number
          status: string
          rejection_reason: string | null
          created_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          week_start_date: string
          amount_usd: number
          rep_track: string
          visit_count_snapshot?: number
          status?: string
          rejection_reason?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          week_start_date?: string
          amount_usd?: number
          rep_track?: string
          visit_count_snapshot?: number
          status?: string
          rejection_reason?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fuel_advances_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      fleet_fuel_authorizations: {
        Row: {
          id: string
          profile_id: string
          vehicle_id: string
          window_start: string
          window_end: string
          recorded_odometer_km: number
          previous_odometer_km: number | null
          recorded_delta_km: number
          submitted_visit_count: number
          visits_pharmacy: number
          visits_doctor: number
          mileage_visit_match: boolean
          fuel_auth_code: string | null
          rejection_reason: string | null
          created_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          vehicle_id: string
          window_start: string
          window_end?: string
          recorded_odometer_km: number
          previous_odometer_km?: number | null
          recorded_delta_km: number
          submitted_visit_count?: number
          visits_pharmacy?: number
          visits_doctor?: number
          mileage_visit_match?: boolean
          fuel_auth_code?: string | null
          rejection_reason?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          vehicle_id?: string
          window_start?: string
          window_end?: string
          recorded_odometer_km?: number
          previous_odometer_km?: number | null
          recorded_delta_km?: number
          submitted_visit_count?: number
          visits_pharmacy?: number
          visits_doctor?: number
          mileage_visit_match?: boolean
          fuel_auth_code?: string | null
          rejection_reason?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fleet_fuel_authorizations_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fleet_fuel_authorizations_vehicle_id_fkey"
            columns: ["vehicle_id"]
            isOneToOne: false
            referencedRelation: "fleet_vehicles"
            referencedColumns: ["id"]
          },
        ]
      }
      fleet_vehicles: {
        Row: {
          id: string
          country_code: string
          label: string
          plate: string | null
          assigned_profile_id: string | null
          last_odometer_km: number | null
          last_service_km: number | null
          insurance_expiry: string | null
          sticker_expiry: string | null
          fire_extinguisher_expiry: string | null
          notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          country_code: string
          label: string
          plate?: string | null
          assigned_profile_id?: string | null
          last_odometer_km?: number | null
          last_service_km?: number | null
          insurance_expiry?: string | null
          sticker_expiry?: string | null
          fire_extinguisher_expiry?: string | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          country_code?: string
          label?: string
          plate?: string | null
          assigned_profile_id?: string | null
          last_odometer_km?: number | null
          last_service_km?: number | null
          insurance_expiry?: string | null
          sticker_expiry?: string | null
          fire_extinguisher_expiry?: string | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "fleet_vehicles_assigned_profile_id_fkey"
            columns: ["assigned_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      governance_manager_digest_log: {
        Row: {
          manager_profile_id: string
          digest_date: string
          item_count: number
          created_at: string
        }
        Insert: {
          manager_profile_id: string
          digest_date: string
          item_count?: number
          created_at?: string
        }
        Update: {
          manager_profile_id?: string
          digest_date?: string
          item_count?: number
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "governance_manager_digest_log_manager_profile_id_fkey"
            columns: ["manager_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      hr_contract_assignments: {
        Row: {
          id: string
          profile_id: string
          template_id: string
          expires_at: string
          signed_at: string | null
          signature_png_base64: string | null
          signed_pdf_storage_path: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          template_id: string
          expires_at: string
          signed_at?: string | null
          signature_png_base64?: string | null
          signed_pdf_storage_path?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          template_id?: string
          expires_at?: string
          signed_at?: string | null
          signature_png_base64?: string | null
          signed_pdf_storage_path?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "hr_contract_assignments_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "hr_contract_assignments_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "hr_contract_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      hr_contract_templates: {
        Row: {
          id: string
          country_code: string
          title: string
          body_text: string
          version_label: string
          is_active: boolean
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          country_code?: string
          title: string
          body_text: string
          version_label?: string
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          country_code?: string
          title?: string
          body_text?: string
          version_label?: string
          is_active?: boolean
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      forex_rates: {
        Row: {
          created_at: string
          effective_date: string
          id: string
          rate: number
          set_by: string | null
          source_note: string | null
        }
        Insert: {
          created_at?: string
          effective_date: string
          id?: string
          rate: number
          set_by?: string | null
          source_note?: string | null
        }
        Update: {
          created_at?: string
          effective_date?: string
          id?: string
          rate?: number
          set_by?: string | null
          source_note?: string | null
        }
        Relationships: []
      }
      invoice_payment_lines: {
        Row: {
          amount_applied: number
          created_at: string
          currency: string
          id: string
          invoice_id: string
          notes: string | null
          payment_id: string
        }
        Insert: {
          amount_applied: number
          created_at?: string
          currency?: string
          id?: string
          invoice_id: string
          notes?: string | null
          payment_id: string
        }
        Update: {
          amount_applied?: number
          created_at?: string
          currency?: string
          id?: string
          invoice_id?: string
          notes?: string | null
          payment_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoice_payment_lines_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "invoices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_payment_lines_invoice_id_fkey"
            columns: ["invoice_id"]
            isOneToOne: false
            referencedRelation: "v_invoice_aging"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_payment_lines_payment_id_fkey"
            columns: ["payment_id"]
            isOneToOne: false
            referencedRelation: "invoice_payments"
            referencedColumns: ["id"]
          },
        ]
      }
      invoice_payments: {
        Row: {
          collected_by: string | null
          collector_name: string | null
          created_at: string
          deleted_at: string | null
          deleted_by: string | null
          id: string
          notes: string | null
          payment_date: string
          payroll_run_id: string | null
          status: string
          total_amount_ssp: number
          total_amount_usd: number
          wm_month_sheet: string | null
        }
        Insert: {
          collected_by?: string | null
          collector_name?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          notes?: string | null
          payment_date: string
          payroll_run_id?: string | null
          status?: string
          total_amount_ssp?: number
          total_amount_usd?: number
          wm_month_sheet?: string | null
        }
        Update: {
          collected_by?: string | null
          collector_name?: string | null
          created_at?: string
          deleted_at?: string | null
          deleted_by?: string | null
          id?: string
          notes?: string | null
          payment_date?: string
          payroll_run_id?: string | null
          status?: string
          total_amount_ssp?: number
          total_amount_usd?: number
          wm_month_sheet?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoice_payments_collected_by_fkey"
            columns: ["collected_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoice_payments_payroll_run_id_fkey"
            columns: ["payroll_run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      invoices: {
        Row: {
          added_by: string | null
          amount_functional_usd: number | null
          balance_due: number | null
          created_at: string
          created_by: string | null
          currency: string
          customer_id: string
          deleted_at: string | null
          deleted_by: string | null
          due_date: string | null
          erp_invoice_id: string | null
          id: string
          invoice_date: string
          invoice_number: string
          location: string | null
          payment_status: string
          sell_note: string | null
          spot_exchange_rate: number | null
          spot_rate_captured_at: string | null
          source: string
          staff_note: string | null
          total_amount: number
          total_paid: number
          updated_at: string
        }
        Insert: {
          added_by?: string | null
          balance_due?: number | null
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_id: string
          deleted_at?: string | null
          deleted_by?: string | null
          due_date?: string | null
          erp_invoice_id?: string | null
          id?: string
          invoice_date: string
          invoice_number: string
          location?: string | null
          payment_status?: string
          sell_note?: string | null
          spot_exchange_rate?: number | null
          spot_rate_captured_at?: string | null
          source?: string
          staff_note?: string | null
          total_amount: number
          total_paid?: number
          updated_at?: string
        }
        Update: {
          added_by?: string | null
          balance_due?: number | null
          created_at?: string
          created_by?: string | null
          currency?: string
          customer_id?: string
          deleted_at?: string | null
          deleted_by?: string | null
          due_date?: string | null
          erp_invoice_id?: string | null
          id?: string
          invoice_date?: string
          invoice_number?: string
          location?: string | null
          payment_status?: string
          sell_note?: string | null
          spot_exchange_rate?: number | null
          spot_rate_captured_at?: string | null
          source?: string
          staff_note?: string | null
          total_amount?: number
          total_paid?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "invoices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "v_customer_outstanding"
            referencedColumns: ["id"]
          },
        ]
      }
      journal_entries: {
        Row: {
          created_at: string | null
          created_by: string | null
          description: string
          id: string
          memo: string | null
          period_month: string | null
          source_id: string | null
          source_type: string
          transaction_date: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          description: string
          id?: string
          memo?: string | null
          period_month?: string | null
          source_id?: string | null
          source_type: string
          transaction_date: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          description?: string
          id?: string
          memo?: string | null
          period_month?: string | null
          source_id?: string | null
          source_type?: string
          transaction_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "journal_entries_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      journal_lines: {
        Row: {
          account_id: string
          credit: number
          currency: string | null
          debit: number
          description: string | null
          id: string
          journal_entry_id: string
        }
        Insert: {
          account_id: string
          credit?: number
          currency?: string | null
          debit?: number
          description?: string | null
          id?: string
          journal_entry_id: string
        }
        Update: {
          account_id?: string
          credit?: number
          currency?: string | null
          debit?: number
          description?: string | null
          id?: string
          journal_entry_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "journal_lines_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "journal_lines_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "v_pl_detail"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "journal_lines_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      kudos: {
        Row: {
          created_at: string
          from_profile_id: string
          id: string
          message: string
          to_profile_id: string
        }
        Insert: {
          created_at?: string
          from_profile_id: string
          id?: string
          message: string
          to_profile_id: string
        }
        Update: {
          created_at?: string
          from_profile_id?: string
          id?: string
          message?: string
          to_profile_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "kudos_from_profile_id_fkey"
            columns: ["from_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "kudos_to_profile_id_fkey"
            columns: ["to_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      leave_requests: {
        Row: {
          created_at: string
          day_count: number
          employee_id: string
          end_date: string
          id: string
          leave_type: Database["public"]["Enums"]["leave_type"]
          reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          start_date: string
          status: Database["public"]["Enums"]["leave_request_status"]
          updated_at: string
        }
        Insert: {
          created_at?: string
          employee_id: string
          end_date: string
          id?: string
          leave_type: Database["public"]["Enums"]["leave_type"]
          reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          start_date: string
          status?: Database["public"]["Enums"]["leave_request_status"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          employee_id?: string
          end_date?: string
          id?: string
          leave_type?: Database["public"]["Enums"]["leave_type"]
          reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          start_date?: string
          status?: Database["public"]["Enums"]["leave_request_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "leave_requests_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_requests_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          action_url: string | null
          created_at: string
          id: string
          message: string
          read: boolean
          recipient_id: string | null
          title: string
          type: string
        }
        Insert: {
          action_url?: string | null
          created_at?: string
          id?: string
          message: string
          read?: boolean
          recipient_id?: string | null
          title: string
          type?: string
        }
        Update: {
          action_url?: string | null
          created_at?: string
          id?: string
          message?: string
          read?: boolean
          recipient_id?: string | null
          title?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_recipient_id_fkey"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payables: {
        Row: {
          account_id: string | null
          amount_ssp: number
          amount_usd: number
          created_at: string
          created_by: string | null
          date: string
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          due_date: string | null
          employee_id: string | null
          id: string
          linked_profile_id: string | null
          outstanding_usd: number
          payable_kind: string
          status: Database["public"]["Enums"]["payable_status"]
          vendor_name: string
        }
        Insert: {
          account_id?: string | null
          amount_ssp?: number
          amount_usd?: number
          created_at?: string
          created_by?: string | null
          date?: string
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          due_date?: string | null
          employee_id?: string | null
          id?: string
          linked_profile_id?: string | null
          outstanding_usd?: number
          payable_kind?: string
          status?: Database["public"]["Enums"]["payable_status"]
          vendor_name: string
        }
        Update: {
          account_id?: string | null
          amount_ssp?: number
          amount_usd?: number
          created_at?: string
          created_by?: string | null
          date?: string
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          due_date?: string | null
          employee_id?: string | null
          id?: string
          linked_profile_id?: string | null
          outstanding_usd?: number
          payable_kind?: string
          status?: Database["public"]["Enums"]["payable_status"]
          vendor_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "payables_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payables_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "v_pl_detail"
            referencedColumns: ["account_id"]
          },
        ]
      }
      crm_field_visits: {
        Row: {
          id: string
          visit_type: string
          product_category: string
          visited_at: string
          location: string | null
          customer_id: string | null
          participant_label: string | null
          competitor_brand: string | null
          competitor_product: string | null
          section_a: Json
          section_b: Json
          section_c: Json
          section_d: Json
          section_e: Json
          section_f: Json
          retailer_margin_expectation_pct: number | null
          retailer_margin_expectation_notes: string | null
          retailer_preferred_price_range: string | null
          retailer_commercial_terms_notes: string | null
          retailer_supplier_pain_delivery: string | null
          retailer_supplier_pain_stockouts: string | null
          retailer_supplier_pain_payment_terms: string | null
          retailer_supplier_pain_support: string | null
          retailer_supplier_pain_other: string | null
          strongest_quote: string | null
          interviewer_takeaway: string | null
          created_by: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          visit_type: string
          product_category?: string
          visited_at?: string
          location?: string | null
          customer_id?: string | null
          participant_label?: string | null
          competitor_brand?: string | null
          competitor_product?: string | null
          section_a?: Json
          section_b?: Json
          section_c?: Json
          section_d?: Json
          section_e?: Json
          section_f?: Json
          retailer_margin_expectation_pct?: number | null
          retailer_margin_expectation_notes?: string | null
          retailer_preferred_price_range?: string | null
          retailer_commercial_terms_notes?: string | null
          retailer_supplier_pain_delivery?: string | null
          retailer_supplier_pain_stockouts?: string | null
          retailer_supplier_pain_payment_terms?: string | null
          retailer_supplier_pain_support?: string | null
          retailer_supplier_pain_other?: string | null
          strongest_quote?: string | null
          interviewer_takeaway?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          visit_type?: string
          product_category?: string
          visited_at?: string
          location?: string | null
          customer_id?: string | null
          participant_label?: string | null
          competitor_brand?: string | null
          competitor_product?: string | null
          section_a?: Json
          section_b?: Json
          section_c?: Json
          section_d?: Json
          section_e?: Json
          section_f?: Json
          retailer_margin_expectation_pct?: number | null
          retailer_margin_expectation_notes?: string | null
          retailer_preferred_price_range?: string | null
          retailer_commercial_terms_notes?: string | null
          retailer_supplier_pain_delivery?: string | null
          retailer_supplier_pain_stockouts?: string | null
          retailer_supplier_pain_payment_terms?: string | null
          retailer_supplier_pain_support?: string | null
          retailer_supplier_pain_other?: string | null
          strongest_quote?: string | null
          interviewer_takeaway?: string | null
          created_by?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_field_visits_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_field_visits_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_doctor_smart_visits: {
        Row: {
          id: string
          facility_id: string
          doctor_id: string
          pharmacy_smart_visit_id: string
          profile_id: string
          submitted_at: string
          products_detailed: Json
          key_message: Json
          objection_handling: Json
          commitment: Json
          feedback: Json
          next_visit_plan: Json
          follow_up_due_date: string | null
          submit_latitude: number | null
          submit_longitude: number | null
          visit_started_at: string | null
          coaching_subject_profile_id: string | null
          manager_coaching_scores: Json | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          facility_id: string
          doctor_id: string
          pharmacy_smart_visit_id: string
          profile_id: string
          submitted_at?: string
          products_detailed?: Json
          key_message?: Json
          objection_handling?: Json
          commitment?: Json
          feedback?: Json
          next_visit_plan?: Json
          follow_up_due_date?: string | null
          submit_latitude?: number | null
          submit_longitude?: number | null
          visit_started_at?: string | null
          coaching_subject_profile_id?: string | null
          manager_coaching_scores?: Json | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          facility_id?: string
          doctor_id?: string
          pharmacy_smart_visit_id?: string
          profile_id?: string
          submitted_at?: string
          products_detailed?: Json
          key_message?: Json
          objection_handling?: Json
          commitment?: Json
          feedback?: Json
          next_visit_plan?: Json
          follow_up_due_date?: string | null
          submit_latitude?: number | null
          submit_longitude?: number | null
          visit_started_at?: string | null
          coaching_subject_profile_id?: string | null
          manager_coaching_scores?: Json | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_doctor_smart_visits_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "crm_health_facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_doctor_smart_visits_doctor_id_fkey"
            columns: ["doctor_id"]
            isOneToOne: false
            referencedRelation: "crm_facility_doctors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_doctor_smart_visits_pharmacy_smart_visit_id_fkey"
            columns: ["pharmacy_smart_visit_id"]
            isOneToOne: false
            referencedRelation: "crm_pharmacy_smart_visits"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_doctor_smart_visits_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_doctor_smart_visits_coaching_subject_profile_id_fkey"
            columns: ["coaching_subject_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_facility_doctors: {
        Row: {
          id: string
          facility_id: string
          display_name: string
          specialty: string | null
          territory_segment: Database["public"]["Enums"]["crm_territory_segment"]
          clinic_customer_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          facility_id: string
          display_name: string
          specialty?: string | null
          territory_segment?: Database["public"]["Enums"]["crm_territory_segment"]
          clinic_customer_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          facility_id?: string
          display_name?: string
          specialty?: string | null
          territory_segment?: Database["public"]["Enums"]["crm_territory_segment"]
          clinic_customer_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_facility_doctors_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "crm_health_facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_facility_doctors_clinic_customer_id_fkey"
            columns: ["clinic_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_doctors: {
        Row: {
          id: string
          salutation: string | null
          first_name: string | null
          middle_name: string | null
          last_name: string | null
          preferred_name: string | null
          gender: string | null
          date_of_birth: string | null
          national_id: string | null
          phone_primary: string | null
          phone_secondary: string | null
          email: string | null
          whatsapp: string | null
          tribe: string | null
          county: string | null
          sub_county: string | null
          city_town: string | null
          physical_address: string | null
          photo_url: string | null
          medical_specialty: string | null
          sub_specialty: string | null
          qualification: string | null
          license_number: string | null
          medical_council_registration: string | null
          years_in_practice: number | null
          languages_spoken: string | null
          professional_notes: string | null
          workplace_name: string | null
          workplace_type: string | null
          workplace_address: string | null
          workplace_phone: string | null
          department: string | null
          facility_id: string | null
          clinic_customer_id: string | null
          facility_doctor_id: string | null
          monthly_patient_volume: number | null
          potential_score: number | null
          satisfaction_score: number | null
          last_contact_date: string | null
          next_follow_up_date: string | null
          visit_notes: string | null
          auto_classification: Database["public"]["Enums"]["crm_territory_segment"]
          manual_classification_override: Database["public"]["Enums"]["crm_territory_segment"] | null
          assigned_rep_profile_id: string | null
          created_by_profile_id: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          salutation?: string | null
          first_name?: string | null
          middle_name?: string | null
          last_name?: string | null
          preferred_name?: string | null
          gender?: string | null
          date_of_birth?: string | null
          national_id?: string | null
          phone_primary?: string | null
          phone_secondary?: string | null
          email?: string | null
          whatsapp?: string | null
          tribe?: string | null
          county?: string | null
          sub_county?: string | null
          city_town?: string | null
          physical_address?: string | null
          photo_url?: string | null
          medical_specialty?: string | null
          sub_specialty?: string | null
          qualification?: string | null
          license_number?: string | null
          medical_council_registration?: string | null
          years_in_practice?: number | null
          languages_spoken?: string | null
          professional_notes?: string | null
          workplace_name?: string | null
          workplace_type?: string | null
          workplace_address?: string | null
          workplace_phone?: string | null
          department?: string | null
          facility_id?: string | null
          clinic_customer_id?: string | null
          facility_doctor_id?: string | null
          monthly_patient_volume?: number | null
          potential_score?: number | null
          satisfaction_score?: number | null
          last_contact_date?: string | null
          next_follow_up_date?: string | null
          visit_notes?: string | null
          auto_classification?: Database["public"]["Enums"]["crm_territory_segment"]
          manual_classification_override?: Database["public"]["Enums"]["crm_territory_segment"] | null
          assigned_rep_profile_id?: string | null
          created_by_profile_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          salutation?: string | null
          first_name?: string | null
          middle_name?: string | null
          last_name?: string | null
          preferred_name?: string | null
          gender?: string | null
          date_of_birth?: string | null
          national_id?: string | null
          phone_primary?: string | null
          phone_secondary?: string | null
          email?: string | null
          whatsapp?: string | null
          tribe?: string | null
          county?: string | null
          sub_county?: string | null
          city_town?: string | null
          physical_address?: string | null
          photo_url?: string | null
          medical_specialty?: string | null
          sub_specialty?: string | null
          qualification?: string | null
          license_number?: string | null
          medical_council_registration?: string | null
          years_in_practice?: number | null
          languages_spoken?: string | null
          professional_notes?: string | null
          workplace_name?: string | null
          workplace_type?: string | null
          workplace_address?: string | null
          workplace_phone?: string | null
          department?: string | null
          facility_id?: string | null
          clinic_customer_id?: string | null
          facility_doctor_id?: string | null
          monthly_patient_volume?: number | null
          potential_score?: number | null
          satisfaction_score?: number | null
          last_contact_date?: string | null
          next_follow_up_date?: string | null
          visit_notes?: string | null
          auto_classification?: Database["public"]["Enums"]["crm_territory_segment"]
          manual_classification_override?: Database["public"]["Enums"]["crm_territory_segment"] | null
          assigned_rep_profile_id?: string | null
          created_by_profile_id?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_doctors_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "crm_health_facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_doctors_clinic_customer_id_fkey"
            columns: ["clinic_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_doctors_facility_doctor_id_fkey"
            columns: ["facility_doctor_id"]
            isOneToOne: false
            referencedRelation: "crm_facility_doctors"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_doctors_assigned_rep_profile_id_fkey"
            columns: ["assigned_rep_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_doctors_created_by_profile_id_fkey"
            columns: ["created_by_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_reference_list_items: {
        Row: {
          id: string
          list_key: string
          label: string
          sort_order: number
          is_active: boolean
          created_at: string
        }
        Insert: {
          id?: string
          list_key: string
          label: string
          sort_order?: number
          is_active?: boolean
          created_at?: string
        }
        Update: {
          id?: string
          list_key?: string
          label?: string
          sort_order?: number
          is_active?: boolean
          created_at?: string
        }
        Relationships: []
      }
      crm_doctor_classification_settings: {
        Row: {
          id: number
          tier_a_min_patient_volume: number
          tier_a_min_potential_score: number
          tier_b_min_patient_volume: number
          tier_b_min_potential_score: number
          updated_at: string
        }
        Insert: {
          id?: number
          tier_a_min_patient_volume?: number
          tier_a_min_potential_score?: number
          tier_b_min_patient_volume?: number
          tier_b_min_potential_score?: number
          updated_at?: string
        }
        Update: {
          id?: number
          tier_a_min_patient_volume?: number
          tier_a_min_potential_score?: number
          tier_b_min_patient_volume?: number
          tier_b_min_potential_score?: number
          updated_at?: string
        }
        Relationships: []
      }
      crm_facility_pharmacies: {
        Row: {
          facility_id: string
          pharmacy_customer_id: string
          sort_order: number
        }
        Insert: {
          facility_id: string
          pharmacy_customer_id: string
          sort_order?: number
        }
        Update: {
          facility_id?: string
          pharmacy_customer_id?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "crm_facility_pharmacies_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "crm_health_facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_facility_pharmacies_pharmacy_customer_id_fkey"
            columns: ["pharmacy_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_facility_seeding_agreements: {
        Row: {
          id: string
          facility_id: string
          product_id: string
          status: string
          notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          facility_id: string
          product_id: string
          status?: string
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          facility_id?: string
          product_id?: string
          status?: string
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_facility_seeding_agreements_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "crm_health_facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_facility_seeding_agreements_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_health_facilities: {
        Row: {
          id: string
          name: string
          territory_zone: string | null
          territory_segment: Database["public"]["Enums"]["crm_territory_segment"]
          notes: string | null
          latitude: number | null
          longitude: number | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          name: string
          territory_zone?: string | null
          territory_segment?: Database["public"]["Enums"]["crm_territory_segment"]
          notes?: string | null
          latitude?: number | null
          longitude?: number | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          name?: string
          territory_zone?: string | null
          territory_segment?: Database["public"]["Enums"]["crm_territory_segment"]
          notes?: string | null
          latitude?: number | null
          longitude?: number | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      crm_monthly_targets: {
        Row: {
          id: string
          profile_id: string
          target_month: string
          target_amount: number
          currency: Database["public"]["Enums"]["currency"]
          notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          target_month: string
          target_amount: number
          currency?: Database["public"]["Enums"]["currency"]
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          target_month?: string
          target_amount?: number
          currency?: Database["public"]["Enums"]["currency"]
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_monthly_targets_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_monthly_strategic_reports: {
        Row: {
          id: string
          profile_id: string
          report_month: string
          status: string
          market_share_insights: string
          strategic_recommendations: string
          sales_actual: number | null
          sales_target: number | null
          key_accounts_performance: Json
          compiled_pulse: Json
          submitted_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          report_month: string
          status?: string
          market_share_insights?: string
          strategic_recommendations?: string
          sales_actual?: number | null
          sales_target?: number | null
          key_accounts_performance?: Json
          compiled_pulse?: Json
          submitted_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          report_month?: string
          status?: string
          market_share_insights?: string
          strategic_recommendations?: string
          sales_actual?: number | null
          sales_target?: number | null
          key_accounts_performance?: Json
          compiled_pulse?: Json
          submitted_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_monthly_strategic_reports_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_onboarding_deliverables: {
        Row: {
          id: string
          employee_id: string
          profile_id: string
          kind: Database["public"]["Enums"]["crm_onboarding_deliverable_kind"]
          storage_path: string
          original_filename: string | null
          mime_type: string | null
          file_size_bytes: number | null
          phase_at_submit: number
          review_status: Database["public"]["Enums"]["crm_onboarding_review_status"]
          reviewed_at: string | null
          reviewed_by: string | null
          admin_notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          employee_id: string
          profile_id: string
          kind: Database["public"]["Enums"]["crm_onboarding_deliverable_kind"]
          storage_path: string
          original_filename?: string | null
          mime_type?: string | null
          file_size_bytes?: number | null
          phase_at_submit?: number
          review_status?: Database["public"]["Enums"]["crm_onboarding_review_status"]
          reviewed_at?: string | null
          reviewed_by?: string | null
          admin_notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          employee_id?: string
          profile_id?: string
          kind?: Database["public"]["Enums"]["crm_onboarding_deliverable_kind"]
          storage_path?: string
          original_filename?: string | null
          mime_type?: string | null
          file_size_bytes?: number | null
          phase_at_submit?: number
          review_status?: Database["public"]["Enums"]["crm_onboarding_review_status"]
          reviewed_at?: string | null
          reviewed_by?: string | null
          admin_notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_onboarding_deliverables_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_onboarding_deliverables_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_onboarding_deliverables_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_pharmacy_smart_visits: {
        Row: {
          id: string
          facility_id: string
          pharmacy_customer_id: string
          profile_id: string
          submitted_at: string
          stock_audit: Json
          competitor_check: Json
          order_activation: Json
          summary_snapshot: Json
          submit_latitude: number | null
          submit_longitude: number | null
          visit_started_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          facility_id: string
          pharmacy_customer_id: string
          profile_id: string
          submitted_at?: string
          stock_audit?: Json
          competitor_check?: Json
          order_activation?: Json
          summary_snapshot?: Json
          submit_latitude?: number | null
          submit_longitude?: number | null
          visit_started_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          facility_id?: string
          pharmacy_customer_id?: string
          profile_id?: string
          submitted_at?: string
          stock_audit?: Json
          competitor_check?: Json
          order_activation?: Json
          summary_snapshot?: Json
          submit_latitude?: number | null
          submit_longitude?: number | null
          visit_started_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_pharmacy_smart_visits_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "crm_health_facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_pharmacy_smart_visits_pharmacy_customer_id_fkey"
            columns: ["pharmacy_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_pharmacy_smart_visits_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_product_battlecards: {
        Row: {
          id: string
          product_id: string
          hook_text: string | null
          problem_statement: string | null
          solution_pitch: string | null
          clinical_proof_points: Json
          objection_responses: Json
          competitor_weaknesses: string | null
          training_video_url: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          product_id: string
          hook_text?: string | null
          problem_statement?: string | null
          solution_pitch?: string | null
          clinical_proof_points?: Json
          objection_responses?: Json
          competitor_weaknesses?: string | null
          training_video_url?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          product_id?: string
          hook_text?: string | null
          problem_statement?: string | null
          solution_pitch?: string | null
          clinical_proof_points?: Json
          objection_responses?: Json
          competitor_weaknesses?: string | null
          training_video_url?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_product_battlecards_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: true
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_product_marketing_blocks: {
        Row: {
          id: string
          product_id: string
          kind: Database["public"]["Enums"]["crm_product_marketing_kind"]
          title: string | null
          body: string
          sort_order: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          product_id: string
          kind: Database["public"]["Enums"]["crm_product_marketing_kind"]
          title?: string | null
          body?: string
          sort_order?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          product_id?: string
          kind?: Database["public"]["Enums"]["crm_product_marketing_kind"]
          title?: string | null
          body?: string
          sort_order?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_product_marketing_blocks_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_rep_facility_access: {
        Row: {
          profile_id: string
          facility_id: string
          created_at: string
        }
        Insert: {
          profile_id: string
          facility_id: string
          created_at?: string
        }
        Update: {
          profile_id?: string
          facility_id?: string
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_rep_facility_access_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_rep_facility_access_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "crm_health_facilities"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_rep_manager_follow_ups: {
        Row: {
          id: string
          profile_id: string
          manager_profile_id: string | null
          facility_id: string
          pharmacy_customer_id: string | null
          kind: string
          title: string
          detail: string
          created_at: string
          resolved_at: string | null
          resolved_by: string | null
        }
        Insert: {
          id?: string
          profile_id: string
          manager_profile_id?: string | null
          facility_id: string
          pharmacy_customer_id?: string | null
          kind: string
          title: string
          detail?: string
          created_at?: string
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Update: {
          id?: string
          profile_id?: string
          manager_profile_id?: string | null
          facility_id?: string
          pharmacy_customer_id?: string | null
          kind?: string
          title?: string
          detail?: string
          created_at?: string
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "crm_rep_manager_follow_ups_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_rep_manager_follow_ups_manager_profile_id_fkey"
            columns: ["manager_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_rep_manager_follow_ups_facility_id_fkey"
            columns: ["facility_id"]
            isOneToOne: false
            referencedRelation: "crm_health_facilities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_rep_manager_follow_ups_pharmacy_customer_id_fkey"
            columns: ["pharmacy_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_rep_manager_follow_ups_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_seeding_partners: {
        Row: {
          id: string
          display_name: string
          partner_type: string
          handle: string | null
          platform: string | null
          specialty: string | null
          clinic_name: string | null
          organization_name: string | null
          contact_notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          display_name: string
          partner_type?: string
          handle?: string | null
          platform?: string | null
          specialty?: string | null
          clinic_name?: string | null
          organization_name?: string | null
          contact_notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          display_name?: string
          partner_type?: string
          handle?: string | null
          platform?: string | null
          specialty?: string | null
          clinic_name?: string | null
          organization_name?: string | null
          contact_notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      crm_weekly_manager_summaries: {
        Row: {
          id: string
          period_end_date: string
          manager_profile_id: string
          coaching_notes: string
          market_intelligence_notes: string
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          period_end_date: string
          manager_profile_id: string
          coaching_notes?: string
          market_intelligence_notes?: string
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          period_end_date?: string
          manager_profile_id?: string
          coaching_notes?: string
          market_intelligence_notes?: string
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_weekly_manager_summaries_manager_profile_id_fkey"
            columns: ["manager_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_reports: {
        Row: {
          id: string
          profile_id: string
          period_end_date: string
          status: string
          compiled_snapshot: Json
          wins: string
          challenges: string
          next_week_plan: string
          submitted_at: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          period_end_date: string
          status?: string
          compiled_snapshot?: Json
          wins?: string
          challenges?: string
          next_week_plan?: string
          submitted_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          period_end_date?: string
          status?: string
          compiled_snapshot?: Json
          wins?: string
          challenges?: string
          next_week_plan?: string
          submitted_at?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_reports_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_pharmacy_ugc_tracking: {
        Row: {
          id: string
          partner_id: string
          pharmacy_customer_id: string
          product_id: string | null
          product_category: string
          campaign_label: string | null
          product_notes: string | null
          status: string
          expected_margin_pct: number | null
          expected_margin_notes: string | null
          launch_support_notes: string | null
          scheduled_post_date: string | null
          post_url: string | null
          ugc_asset_url: string | null
          notes: string | null
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          partner_id: string
          pharmacy_customer_id: string
          product_id?: string | null
          product_category?: string
          campaign_label?: string | null
          product_notes?: string | null
          status?: string
          expected_margin_pct?: number | null
          expected_margin_notes?: string | null
          launch_support_notes?: string | null
          scheduled_post_date?: string | null
          post_url?: string | null
          ugc_asset_url?: string | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          partner_id?: string
          pharmacy_customer_id?: string
          product_id?: string | null
          product_category?: string
          campaign_label?: string | null
          product_notes?: string | null
          status?: string
          expected_margin_pct?: number | null
          expected_margin_notes?: string | null
          launch_support_notes?: string | null
          scheduled_post_date?: string | null
          post_url?: string | null
          ugc_asset_url?: string | null
          notes?: string | null
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_pharmacy_ugc_tracking_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "crm_seeding_partners"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_pharmacy_ugc_tracking_pharmacy_customer_id_fkey"
            columns: ["pharmacy_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_pharmacy_ugc_tracking_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          active_ingredients: string | null
          atc_code: string | null
          base_unit_label: string | null
          benefit_1: string | null
          benefit_2: string | null
          benefit_3: string | null
          brand_name: string
          country_of_origin: string | null
          created_at: string
          deleted_at: string | null
          dosage_form: string | null
          feature_1: string | null
          feature_2: string | null
          feature_3: string | null
          generic_name: string | null
          id: string
          is_active: boolean
          is_ltr_exclusive: boolean
          min_wholesale_price: number | null
          regulatory_status: string | null
          seeding_category: string | null
          storage_condition: string | null
          strength_label: string | null
          target_retail_price: number | null
          updated_at: string
        }
        Insert: {
          active_ingredients?: string | null
          atc_code?: string | null
          base_unit_label?: string | null
          benefit_1?: string | null
          benefit_2?: string | null
          benefit_3?: string | null
          brand_name: string
          country_of_origin?: string | null
          created_at?: string
          deleted_at?: string | null
          dosage_form?: string | null
          feature_1?: string | null
          feature_2?: string | null
          feature_3?: string | null
          generic_name?: string | null
          id?: string
          is_active?: boolean
          is_ltr_exclusive?: boolean
          min_wholesale_price?: number | null
          regulatory_status?: string | null
          seeding_category?: string | null
          storage_condition?: string | null
          strength_label?: string | null
          target_retail_price?: number | null
          updated_at?: string
        }
        Update: {
          active_ingredients?: string | null
          atc_code?: string | null
          base_unit_label?: string | null
          benefit_1?: string | null
          benefit_2?: string | null
          benefit_3?: string | null
          brand_name?: string
          country_of_origin?: string | null
          created_at?: string
          deleted_at?: string | null
          dosage_form?: string | null
          feature_1?: string | null
          feature_2?: string | null
          feature_3?: string | null
          generic_name?: string | null
          id?: string
          is_active?: boolean
          is_ltr_exclusive?: boolean
          min_wholesale_price?: number | null
          regulatory_status?: string | null
          seeding_category?: string | null
          storage_condition?: string | null
          strength_label?: string | null
          target_retail_price?: number | null
          updated_at?: string
        }
        Relationships: []
      }
      unit_conversion_matrix: {
        Row: {
          id: string
          sku_id: string
          tier_rank: number
          uom_code: string
          display_label: string
          lsu_per_package: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          sku_id: string
          tier_rank: number
          uom_code: string
          display_label: string
          lsu_per_package: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          sku_id?: string
          tier_rank?: number
          uom_code?: string
          display_label?: string
          lsu_per_package?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: 'unit_conversion_matrix_sku_id_fkey'
            columns: ['sku_id']
            isOneToOne: false
            referencedRelation: 'products'
            referencedColumns: ['id']
          },
        ]
      }
      crm_commitments: {
        Row: {
          clinic_customer_id: string | null
          created_at: string
          created_by: string | null
          currency: Database["public"]["Enums"]["currency"]
          customer_id: string | null
          employee_id: string
          fulfillment_notified_at: string | null
          id: string
          notes: string | null
          period_month: string | null
          pharmacy_customer_id: string | null
          product_id: string | null
          product_name: string | null
          quantity: number | null
          status: string
          target_bonus_amount: number
          updated_at: string
        }
        Insert: {
          clinic_customer_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: Database["public"]["Enums"]["currency"]
          customer_id?: string | null
          employee_id: string
          fulfillment_notified_at?: string | null
          id?: string
          notes?: string | null
          period_month?: string | null
          pharmacy_customer_id?: string | null
          product_id?: string | null
          product_name?: string | null
          quantity?: number | null
          status?: string
          target_bonus_amount?: number
          updated_at?: string
        }
        Update: {
          clinic_customer_id?: string | null
          created_at?: string
          created_by?: string | null
          currency?: Database["public"]["Enums"]["currency"]
          customer_id?: string | null
          employee_id?: string
          fulfillment_notified_at?: string | null
          id?: string
          notes?: string | null
          period_month?: string | null
          pharmacy_customer_id?: string | null
          product_id?: string | null
          product_name?: string | null
          quantity?: number | null
          status?: string
          target_bonus_amount?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_commitments_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_commitments_clinic_customer_id_fkey"
            columns: ["clinic_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_commitments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_commitments_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_commitments_pharmacy_customer_id_fkey"
            columns: ["pharmacy_customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "crm_commitments_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_daily_evening_rollups: {
        Row: {
          id: string
          profile_id: string
          rollup_date: string
          aggregated_snapshot: Json
          pharmacy_visit_ids: string[]
          doctor_visit_ids: string[]
          submitted_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          rollup_date?: string
          aggregated_snapshot?: Json
          pharmacy_visit_ids?: string[]
          doctor_visit_ids?: string[]
          submitted_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          rollup_date?: string
          aggregated_snapshot?: Json
          pharmacy_visit_ids?: string[]
          doctor_visit_ids?: string[]
          submitted_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_daily_evening_rollups_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      crm_daily_field_plan: {
        Row: {
          id: string
          profile_id: string
          plan_date: string
          priority_visits: Json
          goal_calls: number
          goal_orders: number
          goal_activations: number
          created_at: string
          updated_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          plan_date?: string
          priority_visits?: Json
          goal_calls?: number
          goal_orders?: number
          goal_activations?: number
          created_at?: string
          updated_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          plan_date?: string
          priority_visits?: Json
          goal_calls?: number
          goal_orders?: number
          goal_activations?: number
          created_at?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "crm_daily_field_plan_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_run_items: {
        Row: {
          bonus_employee_of_month: number
          bonus_sales_target: number
          bonus_sales_target_crm_commitment_id: string | null
          bonus_year_end: number
          created_at: string
          currency: Database["public"]["Enums"]["currency"]
          deductions: number
          employee_id: string
          end_of_service_payment: number
          gross_pay_ssp: number
          gross_pay_usd: number
          id: string
          net_pay_ssp: number
          net_pay_usd: number
          paid_in_cash_ssp: number
          paid_in_cash_usd: number
          credited_to_savings_ssp: number
          credited_to_savings_usd: number
          notes: string | null
          other_deduction: number
          payslip_email_error: string | null
          payslip_email_sent_at: string | null
          payment_method: string
          payroll_run_id: string
          salary_ssp: number
          salary_usd: number
          tax_deduction: number
        }
        Insert: {
          bonus_employee_of_month?: number
          bonus_sales_target?: number
          bonus_sales_target_crm_commitment_id?: string | null
          bonus_year_end?: number
          created_at?: string
          currency?: Database["public"]["Enums"]["currency"]
          deductions?: number
          employee_id: string
          end_of_service_payment?: number
          gross_pay_ssp?: number
          gross_pay_usd?: number
          id?: string
          net_pay_ssp?: number
          net_pay_usd?: number
          paid_in_cash_ssp?: number
          paid_in_cash_usd?: number
          credited_to_savings_ssp?: number
          credited_to_savings_usd?: number
          notes?: string | null
          other_deduction?: number
          payment_method?: string
          payroll_run_id: string
          salary_ssp?: number
          salary_usd?: number
          tax_deduction?: number
        }
        Update: {
          bonus_employee_of_month?: number
          bonus_sales_target?: number
          bonus_sales_target_crm_commitment_id?: string | null
          bonus_year_end?: number
          created_at?: string
          currency?: Database["public"]["Enums"]["currency"]
          deductions?: number
          employee_id?: string
          end_of_service_payment?: number
          gross_pay_ssp?: number
          gross_pay_usd?: number
          id?: string
          net_pay_ssp?: number
          net_pay_usd?: number
          paid_in_cash_ssp?: number
          paid_in_cash_usd?: number
          credited_to_savings_ssp?: number
          credited_to_savings_usd?: number
          notes?: string | null
          other_deduction?: number
          payment_method?: string
          payroll_run_id?: string
          salary_ssp?: number
          salary_usd?: number
          tax_deduction?: number
        }
        Relationships: [
          {
            foreignKeyName: "payroll_run_items_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_run_items_payroll_run_id_fkey"
            columns: ["payroll_run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_salary_advances: {
        Row: {
          advance_date: string
          amount: number
          created_at: string
          created_by: string | null
          currency: Database["public"]["Enums"]["currency"]
          employee_id: string
          id: string
          note: string | null
          outstanding_amount: number
          settled_by_run_id: string | null
          source_account_id: string
          status: string
        }
        Insert: {
          advance_date?: string
          amount: number
          created_at?: string
          created_by?: string | null
          currency: Database["public"]["Enums"]["currency"]
          employee_id: string
          id?: string
          note?: string | null
          outstanding_amount: number
          settled_by_run_id?: string | null
          source_account_id: string
          status?: string
        }
        Update: {
          advance_date?: string
          amount?: number
          created_at?: string
          created_by?: string | null
          currency?: Database["public"]["Enums"]["currency"]
          employee_id?: string
          id?: string
          note?: string | null
          outstanding_amount?: number
          settled_by_run_id?: string | null
          source_account_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_salary_advances_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_salary_advances_source_account_id_fkey"
            columns: ["source_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_salary_advances_settled_by_run_id_fkey"
            columns: ["settled_by_run_id"]
            isOneToOne: false
            referencedRelation: "payroll_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      employee_video_views: {
        Row: {
          battlecard_id: string
          completed_at: string | null
          created_at: string
          employee_id: string
          id: string
          last_position_seconds: number
          updated_at: string
        }
        Insert: {
          battlecard_id: string
          completed_at?: string | null
          created_at?: string
          employee_id: string
          id?: string
          last_position_seconds?: number
          updated_at?: string
        }
        Update: {
          battlecard_id?: string
          completed_at?: string | null
          created_at?: string
          employee_id?: string
          id?: string
          last_position_seconds?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "employee_video_views_battlecard_id_fkey"
            columns: ["battlecard_id"]
            isOneToOne: false
            referencedRelation: "crm_product_battlecards"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "employee_video_views_employee_id_fkey"
            columns: ["employee_id"]
            isOneToOne: false
            referencedRelation: "employees"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_runs: {
        Row: {
          created_at: string
          finalized_at: string | null
          id: string
          month_label: string
          run_by: string | null
          status: Database["public"]["Enums"]["payroll_status"]
          total_amount_ssp: number
          total_amount_usd: number
        }
        Insert: {
          created_at?: string
          finalized_at?: string | null
          id?: string
          month_label: string
          run_by?: string | null
          status?: Database["public"]["Enums"]["payroll_status"]
          total_amount_ssp?: number
          total_amount_usd?: number
        }
        Update: {
          created_at?: string
          finalized_at?: string | null
          id?: string
          month_label?: string
          run_by?: string | null
          status?: Database["public"]["Enums"]["payroll_status"]
          total_amount_ssp?: number
          total_amount_usd?: number
        }
        Relationships: []
      }
      petty_cash_floats: {
        Row: {
          amount: number
          amount_returned: number
          amount_spent: number
          created_at: string
          currency: string
          date_issued: string
          date_returned: string | null
          id: string
          issued_by: string | null
          issued_to: string | null
          notes: string | null
          purpose: string | null
          status: string
        }
        Insert: {
          amount: number
          amount_returned?: number
          amount_spent?: number
          created_at?: string
          currency: string
          date_issued?: string
          date_returned?: string | null
          id?: string
          issued_by?: string | null
          issued_to?: string | null
          notes?: string | null
          purpose?: string | null
          status?: string
        }
        Update: {
          amount?: number
          amount_returned?: number
          amount_spent?: number
          created_at?: string
          currency?: string
          date_issued?: string
          date_returned?: string | null
          id?: string
          issued_by?: string | null
          issued_to?: string | null
          notes?: string | null
          purpose?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "petty_cash_floats_issued_by_fkey"
            columns: ["issued_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "petty_cash_floats_issued_to_fkey"
            columns: ["issued_to"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          app_lock_enabled: boolean
          app_role: Database["public"]["Enums"]["app_role"]
          created_at: string
          department: string | null
          email: string
          expo_push_token: string | null
          full_name: string
          id: string
          lock_pin_hash: string | null
          lock_pin_set_at: string | null
          modules_access: Json | null
          status: string
          status_note: string | null
          updated_at: string
          username: string | null
          rep_performance_score: number | null
          territory_health_score: number | null
          field_scores_updated_at: string | null
          field_manager_profile_id: string | null
          exclude_from_fuel_payout: boolean
          fuel_included_in_salary: boolean
          vehicle_type: Database["public"]["Enums"]["rep_vehicle_type"]
        }
        Insert: {
          app_role?: Database["public"]["Enums"]["app_role"]
          created_at?: string
          department?: string | null
          email: string
          expo_push_token?: string | null
          full_name?: string
          id: string
          modules_access?: Json | null
          status?: string
          status_note?: string | null
          updated_at?: string
          username?: string | null
          field_manager_profile_id?: string | null
          exclude_from_fuel_payout?: boolean
          fuel_included_in_salary?: boolean
          vehicle_type?: Database["public"]["Enums"]["rep_vehicle_type"]
        }
        Update: {
          app_role?: Database["public"]["Enums"]["app_role"]
          created_at?: string
          department?: string | null
          email?: string
          expo_push_token?: string | null
          full_name?: string
          id?: string
          modules_access?: Json | null
          status?: string
          status_note?: string | null
          updated_at?: string
          username?: string | null
          rep_performance_score?: number | null
          territory_health_score?: number | null
          field_scores_updated_at?: string | null
          field_manager_profile_id?: string | null
          exclude_from_fuel_payout?: boolean
          fuel_included_in_salary?: boolean
          vehicle_type?: Database["public"]["Enums"]["rep_vehicle_type"]
        }
        Relationships: [
          {
            foreignKeyName: "profiles_field_manager_profile_id_fkey"
            columns: ["field_manager_profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      receivables: {
        Row: {
          account_id: string | null
          amount_ssp: number
          amount_usd: number
          created_at: string
          created_by: string | null
          customer_name: string
          date: string
          deleted_at: string | null
          deleted_by: string | null
          description: string | null
          due_date: string | null
          id: string
          outstanding_usd: number
          status: Database["public"]["Enums"]["receivable_status"]
        }
        Insert: {
          account_id?: string | null
          amount_ssp?: number
          amount_usd?: number
          created_at?: string
          created_by?: string | null
          customer_name: string
          date?: string
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          outstanding_usd?: number
          status?: Database["public"]["Enums"]["receivable_status"]
        }
        Update: {
          account_id?: string | null
          amount_ssp?: number
          amount_usd?: number
          created_at?: string
          created_by?: string | null
          customer_name?: string
          date?: string
          deleted_at?: string | null
          deleted_by?: string | null
          description?: string | null
          due_date?: string | null
          id?: string
          outstanding_usd?: number
          status?: Database["public"]["Enums"]["receivable_status"]
        }
        Relationships: [
          {
            foreignKeyName: "receivables_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "receivables_account_id_fkey"
            columns: ["account_id"]
            isOneToOne: false
            referencedRelation: "v_pl_detail"
            referencedColumns: ["account_id"]
          },
        ]
      }
      ssp_exchanges: {
        Row: {
          created_at: string
          date: string
          exchange_rate: number
          forex_bureau: string | null
          id: string
          notes: string | null
          profile_id: string
          profit_loss_usd: number | null
          ssp_amount: number
          usd_received: number
        }
        Insert: {
          created_at?: string
          date?: string
          exchange_rate: number
          forex_bureau?: string | null
          id?: string
          notes?: string | null
          profile_id: string
          profit_loss_usd?: number | null
          ssp_amount: number
          usd_received: number
        }
        Update: {
          created_at?: string
          date?: string
          exchange_rate?: number
          forex_bureau?: string | null
          id?: string
          notes?: string | null
          profile_id?: string
          profit_loss_usd?: number | null
          ssp_amount?: number
          usd_received?: number
        }
        Relationships: [
          {
            foreignKeyName: "ssp_exchanges_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      system_improvements: {
        Row: {
          id: string
          profile_id: string
          note: string
          page_path: string | null
          app_role: string | null
          created_at: string
        }
        Insert: {
          id?: string
          profile_id: string
          note: string
          page_path?: string | null
          app_role?: string | null
          created_at?: string
        }
        Update: {
          id?: string
          profile_id?: string
          note?: string
          page_path?: string | null
          app_role?: string | null
          created_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "system_improvements_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      system_settings: {
        Row: {
          expense_approval_threshold_usd: number
          id: number
          industry_type: string
          modules_enabled: Json
          updated_at: string
        }
        Insert: {
          expense_approval_threshold_usd?: number
          id?: number
          industry_type?: string
          modules_enabled?: Json
          updated_at?: string
        }
        Update: {
          expense_approval_threshold_usd?: number
          id?: number
          industry_type?: string
          modules_enabled?: Json
          updated_at?: string
        }
        Relationships: []
      }
      transfers: {
        Row: {
          amount: number
          created_at: string
          created_by: string | null
          currency: Database["public"]["Enums"]["currency"]
          date: string
          exchange_rate_used: number | null
          from_account_id: string
          id: string
          note: string | null
          to_account_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          created_by?: string | null
          currency: Database["public"]["Enums"]["currency"]
          date?: string
          exchange_rate_used?: number | null
          from_account_id: string
          id?: string
          note?: string | null
          to_account_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          created_by?: string | null
          currency?: Database["public"]["Enums"]["currency"]
          date?: string
          exchange_rate_used?: number | null
          from_account_id?: string
          id?: string
          note?: string | null
          to_account_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "transfers_from_account_id_fkey"
            columns: ["from_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfers_from_account_id_fkey"
            columns: ["from_account_id"]
            isOneToOne: false
            referencedRelation: "v_pl_detail"
            referencedColumns: ["account_id"]
          },
          {
            foreignKeyName: "transfers_to_account_id_fkey"
            columns: ["to_account_id"]
            isOneToOne: false
            referencedRelation: "accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transfers_to_account_id_fkey"
            columns: ["to_account_id"]
            isOneToOne: false
            referencedRelation: "v_pl_detail"
            referencedColumns: ["account_id"]
          },
        ]
      }
    }
    Views: {
      v_bank_journal: {
        Row: {
          credit: number | null
          currency: string | null
          debit: number | null
          description: string | null
          id: string | null
          journal_entry_id: string | null
          source_type: string | null
          transaction_date: string | null
        }
        Relationships: [
          {
            foreignKeyName: "journal_lines_journal_entry_id_fkey"
            columns: ["journal_entry_id"]
            isOneToOne: false
            referencedRelation: "journal_entries"
            referencedColumns: ["id"]
          },
        ]
      }
      v_cash_flow: {
        Row: {
          account_name: string | null
          currency: Database["public"]["Enums"]["currency"] | null
          month: string | null
          net: number | null
          source_type: string | null
          total_in: number | null
          total_out: number | null
        }
        Relationships: []
      }
      v_customer_outstanding: {
        Row: {
          contact_number: string | null
          customer_type: string | null
          id: string | null
          is_active: boolean | null
          latest_due_date: string | null
          location: string | null
          name: string | null
          oldest_due_date: string | null
          open_invoices: number | null
          total_invoices: number | null
          total_outstanding: number | null
        }
        Relationships: []
      }
      v_invoice_aging: {
        Row: {
          aging_bucket: string | null
          balance_due: number | null
          contact_number: string | null
          created_at: string | null
          created_by: string | null
          currency: string | null
          customer_id: string | null
          customer_name: string | null
          customer_type: string | null
          days_outstanding: number | null
          due_date: string | null
          erp_invoice_id: string | null
          id: string | null
          invoice_date: string | null
          invoice_number: string | null
          location: string | null
          payment_status: string | null
          sell_note: string | null
          source: string | null
          staff_note: string | null
          total_amount: number | null
          total_paid: number | null
          updated_at: string | null
        }
        Relationships: [
          {
            foreignKeyName: "invoices_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invoices_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "v_customer_outstanding"
            referencedColumns: ["id"]
          },
        ]
      }
      v_monthly_reconciliation: {
        Row: {
          month: string | null
          ssp_converted_to_usd: number | null
          total_ssp_paid_out: number | null
          total_ssp_received: number | null
          total_usd_paid_out: number | null
          total_usd_received: number | null
          variance: number | null
        }
        Relationships: []
      }
      v_pl_detail: {
        Row: {
          account_id: string | null
          account_name: string | null
          account_type: Database["public"]["Enums"]["account_type"] | null
          currency: Database["public"]["Enums"]["currency"] | null
          month: string | null
          total_credits: number | null
          total_debits: number | null
        }
        Relationships: []
      }
      v_profit_and_loss: {
        Row: {
          expenses: number | null
          month: string | null
          net_profit: number | null
          revenue: number | null
        }
        Relationships: []
      }
      v_trial_balance: {
        Row: {
          balance: number | null
          currency: Database["public"]["Enums"]["currency"] | null
          name: string | null
          total_credits: number | null
          total_debits: number | null
          type: Database["public"]["Enums"]["account_type"] | null
        }
        Relationships: []
      }
      v_hife_clinic_field: {
        Row: {
          address_line: string | null
          assigned_mr_employee_id: string | null
          assigned_sr_employee_id: string | null
          city: string | null
          contact_number: string | null
          created_at: string
          crm_status: string
          customer_type: string
          detailing_strategy: string
          gps_radius_meters: number | null
          gps_verified_at: string | null
          hife_external_code: string | null
          id: string
          is_active: boolean
          latitude: number | null
          location: string | null
          longitude: number | null
          name: string
          penetration_checklist: Json
          penetration_go_no_go: string | null
          penetration_research_notes: string | null
          territory_zone: string | null
          updated_at: string
        }
        Relationships: []
      }
      v_hife_pharmacy_field: {
        Row: {
          address_line: string | null
          assigned_sr_employee_id: string | null
          city: string | null
          contact_number: string | null
          created_at: string
          crm_status: string
          customer_type: string
          gps_radius_meters: number | null
          hife_external_code: string | null
          id: string
          is_active: boolean
          latitude: number | null
          location: string | null
          longitude: number | null
          name: string
          penetration_checklist: Json
          penetration_go_no_go: string | null
          territory_zone: string | null
          updated_at: string
        }
        Relationships: []
      }
      v_hife_customer_battlecard: {
        Row: {
          academic_pride: number | null
          assigned_mr_employee_id: string | null
          assigned_sr_employee_id: string | null
          customer_id: string
          customer_type: string
          hustle_index: number | null
          integrity_score: number | null
          name: string
          strategy_script: string
          territory_zone: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      append_audit_event: {
        Args: {
          p_action: Database["public"]["Enums"]["audit_action"]
          p_correlation_id?: string
          p_device_fingerprint?: string
          p_geo_location?: Json
          p_module?: Database["public"]["Enums"]["audit_module"]
          p_original_user_id?: string
          p_payload_after?: Json
          p_payload_before?: Json
          p_record_count?: number
          p_record_id?: string
          p_resource_label?: string
          p_session_id?: string
          p_severity?: Database["public"]["Enums"]["audit_severity"]
          p_source_ip?: string
          p_table_name?: string
          p_user_agent?: string
        }
        Returns: string
      }
      accrued_salary_to_date: {
        Args: { p_as_of?: string; p_employee_id: string }
        Returns: number
      }
      commercial_onboarding_phase_for_employee: {
        Args: { p_employee_id: string }
        Returns: number | null
      }
      commercial_onboarding_admin_advance_phase: {
        Args: { p_employee_id: string }
        Returns: number
      }
      apply_invoice_payment: {
        Args: {
          p_collected_by: string
          p_collector_name: string
          p_lines: Json
          p_notes: string
          p_payment_date: string
          p_total_amount_ssp: number
          p_total_amount_usd: number
          p_wm_month_sheet: string
        }
        Returns: string
      }
      change_app_lock_pin: {
        Args: { p_new_pin: string; p_old_pin: string }
        Returns: undefined
      }
      clear_app_lock_pin: {
        Args: { p_current_pin: string }
        Returns: undefined
      }
      confirm_custody: {
        Args: {
          actual_ssp: number
          actual_usd: number
          confirmed_by_id: string
          p_discrepancy_note?: string
          submission_id: string
        }
        Returns: undefined
      }
      employee_savings_manual_deposit: {
        Args: { p_amount_usd: number; p_employee_id: string; p_note?: string }
        Returns: undefined
      }
      fleet_request_fuel_authorization: {
        Args: { p_odometer_km: number; p_vehicle_id: string }
        Returns: Json
      }
      governance_send_daily_digest_if_eligible: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      verify_clinic_gps: {
        Args: {
          p_allow_executive_bypass?: boolean
          p_clinic_id: string
          p_lat: number
          p_lng: number
        }
        Returns: Json
      }
      record_salary_advance: {
        Args: {
          p_advance_date?: string
          p_amount: number
          p_employee_id: string
          p_note?: string
          p_source_account_id: string
        }
        Returns: string
      }
      haversine_meters: {
        Args: {
          lat1: number
          lon1: number
          lat2: number
          lon2: number
        }
        Returns: number
      }
      get_app_role: {
        Args: never
        Returns: Database["public"]["Enums"]["app_role"]
      },
      get_my_payroll_linkage_status: {
        Args: never
        Returns: Json
      },
      get_next_ledger_balance: {
        Args: {
          p_amount_in: number
          p_amount_out: number
          p_date: string
          p_ledger_type: string
        }
        Returns: number
      }
      get_admin_smart_alerts: {
        Args: {
          p_rate_ssp_per_usd?: number | null
          p_refresh_velocity?: boolean | null
        }
        Returns: Json
      }
      get_wholesale_dashboard_overview: {
        Args: {
          p_rep_profile_id?: string | null
          p_rate_ssp_per_usd?: number | null
        }
        Returns: Json
      }
      generate_fefo_packing_lines: {
        Args: { p_document_id: string }
        Returns: Json
      }
      parse_gs1_datamatrix: { Args: { p_raw: string }; Returns: Json }
      pharma_carton_gate_check_in: { Args: { p_carton_code: string }; Returns: Json }
      get_pharma_batch_genealogy: { Args: { p_batch_id: string }; Returns: Json }
      gxp_supersede_invoice: {
        Args: {
          p_invoice_id: string
          p_adjustment_kind: string
          p_reason_code: string
          p_notes?: string | null
        }
        Returns: string
      }
      import_erp_invoices: { Args: { data: Json }; Returns: Json }
      is_admin: { Args: never; Returns: boolean }
      leave_request_department_coverage: {
        Args: { p_leave_request_id: string }
        Returns: Json
      }
      list_profiles_for_kudos: {
        Args: { p_limit?: number }
        Returns: {
          id: string
          full_name: string
          app_role: Database["public"]["Enums"]["app_role"]
        }[]
      }
      approve_expense_claim: {
        Args: { p_expense_id: string; p_debit_account_id: string }
        Returns: undefined
      }
      mark_expense_claim_paid: {
        Args: { p_expense_id: string; p_payment_account_id: string | null }
        Returns: undefined
      }
      perform_correction: {
        Args: {
          p_corrected_amount_in: number
          p_corrected_amount_out: number
          p_corrected_description: string
          p_correction_reason: string
          p_original_id: string
        }
        Returns: string
      }
      perform_ssp_exchange: {
        Args: {
          p_daily_rate?: number
          p_date?: string
          p_exchange_rate: number
          p_forex_bureau?: string
          p_notes?: string
          p_ssp_amount: number
          p_usd_received: number
        }
        Returns: string
      }
      pharmacy_gate_status_for_facility: {
        Args: { p_facility_id: string }
        Returns: Json
      }
      post_manual_journal: {
        Args: {
          p_date: string
          p_lines: Json
          p_memo?: string | null
          p_period_month?: string | null
          p_source_type?: string
        }
        Returns: string
      }
      post_to_account: {
        Args: { p_account_id: string; p_amount: number; p_direction: string }
        Returns: undefined
      }
      log_auth_event_failed: {
        Args: { p_identifier: string }
        Returns: undefined
      }
      request_weekly_performance_fuel_advance: {
        Args: { p_week_start: string }
        Returns: Json
      }
      approve_performance_fuel_advance: {
        Args: { p_advance_id: string }
        Returns: Json
      }
      reject_performance_fuel_advance: {
        Args: { p_advance_id: string; p_reason: string }
        Returns: Json
      }
      resolve_login_email: {
        Args: { p_identifier: string }
        Returns: string
      }
      receive_cash_from_erp: {
        Args: {
          p_amount_ssp: number
          p_amount_usd: number
          p_collection_date: string
          p_forex_rate?: number
          p_profile_id: string
          p_skip_cashbook?: boolean
        }
        Returns: number
      }
      compute_end_of_service_payment: {
        Args: { p_employee_id: string }
        Returns: number
      }
      run_payroll: {
        Args: { month_label: string; run_by_id: string; p_disbursement?: Json }
        Returns: string
      }
      set_employee_active: {
        Args: { p_employee_id: string; p_is_active: boolean }
        Returns: Json
      }
      soft_delete_daily_collection: {
        Args: { p_id: string }
        Returns: undefined
      }
      soft_delete_due_collection: {
        Args: { p_id: string }
        Returns: undefined
      }
      set_audit_session_context: {
        Args: {
          p_correlation_id?: string
          p_device_fingerprint?: string
          p_original_user_id?: string
          p_session_id?: string
          p_source_ip?: string
          p_user_agent?: string
        }
        Returns: undefined
      }
      set_app_lock_pin: {
        Args: { p_pin: string }
        Returns: undefined
      }
      set_my_username: {
        Args: { p_username: string }
        Returns: undefined
      }
      submit_custody: {
        Args: {
          amount_ssp: number
          amount_usd: number
          expected_ssp: number
          expected_usd: number
          from_id: string
          p_notes?: string
          to_id: string
        }
        Returns: string
      }
      transfer_funds: {
        Args: {
          amount: number
          currency: string
          from_id: string
          rate?: number
          to_id: string
        }
        Returns: string
      }
      verify_app_lock_pin: {
        Args: { p_pin: string }
        Returns: boolean
      }
    }
    Enums: {
      account_type: "asset" | "liability" | "equity" | "expense" | "revenue"
      app_role:
        | "pos_attendant"
        | "cashier"
        | "store_manager"
        | "sales_representative"
        | "marketing_representative"
        | "wholesale_manager"
        | "operations_manager"
        | "accounting_assistant"
        | "accountant"
        | "auditor"
        | "admin"
        | "ceo"
        | "hr_admin"
        | "customer_portal"
      advance_request_status: "pending" | "approved" | "rejected" | "cancelled"
      audit_action: "INSERT" | "UPDATE" | "DELETE" | "READ" | "EXPORT" | "LOGIN" | "LOGOUT"
      audit_module: "ERP" | "CRM" | "FIN" | "OPS" | "HR" | "SYS"
      audit_severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL"
      currency: "USD" | "SSP"
      crm_territory_segment: "A" | "B" | "C"
      crm_onboarding_deliverable_kind:
        | "territory_map_upload"
        | "field_video_pitch"
        | "phase_reflection_video"
      crm_onboarding_review_status: "pending_review" | "approved" | "needs_revision"
      crm_product_marketing_kind: "key_message" | "clinical_evidence" | "objection_response"
      daily_collection_status: "pending" | "confirmed" | "discrepancy"
      document_vault_type: "license" | "id" | "cert" | "territory_map" | "product_quiz"
      due_collection_status: "pending" | "partial" | "received"
      expense_status: "pending" | "approved" | "rejected" | "pending_approval" | "paid"
      leave_request_status: "pending" | "approved" | "rejected"
      leave_type: "sick" | "annual" | "compassionate"
      payable_status: "pending" | "partial" | "paid" | "overdue"
      payroll_status: "draft" | "finalized"
      receivable_status: "pending" | "partial" | "received" | "overdue"
      rep_vehicle_type: "car" | "motorbike" | "none"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      account_type: ["asset", "liability", "equity", "expense", "revenue"],
      app_role: [
        "pos_attendant",
        "cashier",
        "store_manager",
        "sales_representative",
        "marketing_representative",
        "wholesale_manager",
        "operations_manager",
        "accounting_assistant",
        "accountant",
        "auditor",
        "admin",
        "ceo",
        "hr_admin",
        "customer_portal",
      ],
      audit_action: ["INSERT", "UPDATE", "DELETE", "READ", "EXPORT", "LOGIN", "LOGOUT"],
      audit_module: ["ERP", "CRM", "FIN", "OPS", "HR", "SYS"],
      audit_severity: ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
      advance_request_status: ["pending", "approved", "rejected", "cancelled"],
      currency: ["USD", "SSP"],
      crm_territory_segment: ["A", "B", "C"],
      daily_collection_status: ["pending", "confirmed", "discrepancy"],
      document_vault_type: ["license", "id", "cert", "territory_map", "product_quiz"],
      due_collection_status: ["pending", "partial", "received"],
      expense_status: ["pending", "approved", "rejected", "pending_approval", "paid"],
      leave_request_status: ["pending", "approved", "rejected"],
      leave_type: ["sick", "annual", "compassionate"],
      payable_status: ["pending", "partial", "paid", "overdue"],
      payroll_status: ["draft", "finalized"],
      receivable_status: ["pending", "partial", "received", "overdue"],
      rep_vehicle_type: ["car", "motorbike", "none"],
    },
  },
} as const
