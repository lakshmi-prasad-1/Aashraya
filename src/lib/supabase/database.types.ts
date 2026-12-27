
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "areas": {
                  Row: {
                    "archived_at": string | null,"area_type_id": string | null,"building_id": string,"created_at": string,"floor_id": string | null,"id": string,"name": string,"notes": string | null,"organization_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"area_type_id"?: string | null,"building_id": string,"created_at"?: string,"floor_id"?: string | null,"id"?: string,"name": string,"notes"?: string | null,"organization_id": string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"area_type_id"?: string | null,"building_id"?: string,"created_at"?: string,"floor_id"?: string | null,"id"?: string,"name"?: string,"notes"?: string | null,"organization_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "areas_floor_id_building_id_fkey"
      columns: ["floor_id","building_id"]
isOneToOne: false
      referencedRelation: "floors"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "areas_organization_id_area_type_id_fkey"
      columns: ["organization_id","area_type_id"]
isOneToOne: false
      referencedRelation: "catalog_items"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "areas_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "areas_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"attachments": {
                  Row: {
                    "archived_at": string | null,"building_id": string | null,"created_at": string,"entity_id": string,"entity_type": string,"file_name": string,"id": string,"label": string | null,"mime_type": string,"organization_id": string,"size_bytes": number,"storage_path": string,"uploaded_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"building_id"?: string | null,"created_at"?: string,"entity_id": string,"entity_type": string,"file_name": string,"id"?: string,"label"?: string | null,"mime_type": string,"organization_id": string,"size_bytes": number,"storage_path": string,"uploaded_by"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"building_id"?: string | null,"created_at"?: string,"entity_id"?: string,"entity_type"?: string,"file_name"?: string,"id"?: string,"label"?: string | null,"mime_type"?: string,"organization_id"?: string,"size_bytes"?: number,"storage_path"?: string,"uploaded_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "attachments_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "attachments_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "attachments_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor": string | null,"at": string,"id": number,"new_data": Json | null,"old_data": Json | null,"organization_id": string,"row_id": string | null,"table_name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor"?: string | null,"at"?: string,"id"?: never,"new_data"?: Json | null,"old_data"?: Json | null,"organization_id": string,"row_id"?: string | null,"table_name": string
                  }
                  Update: {
                    "action"?: string,"actor"?: string | null,"at"?: string,"id"?: never,"new_data"?: Json | null,"old_data"?: Json | null,"organization_id"?: string,"row_id"?: string | null,"table_name"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_logs_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"bed_reservations": {
                  Row: {
                    "bed_id": string,"building_id": string,"cancel_reason": string | null,"created_at": string,"created_by": string | null,"enquiry_id": string | null,"from_date": string,"hold_until": string,"id": string,"kind": string,"move_plan": Json | null,"note": string | null,"organization_id": string,"person_name": string,"phone": string | null,"resident_id": string | null,"resolved_at": string | null,"status": string,"to_date": string | null,"token_amount": number,"token_method": string | null,"token_received_on": string | null,"token_state": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bed_id": string,"building_id": string,"cancel_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"enquiry_id"?: string | null,"from_date": string,"hold_until": string,"id"?: string,"kind"?: string,"move_plan"?: Json | null,"note"?: string | null,"organization_id": string,"person_name": string,"phone"?: string | null,"resident_id"?: string | null,"resolved_at"?: string | null,"status"?: string,"to_date"?: string | null,"token_amount"?: number,"token_method"?: string | null,"token_received_on"?: string | null,"token_state"?: string,"updated_at"?: string
                  }
                  Update: {
                    "bed_id"?: string,"building_id"?: string,"cancel_reason"?: string | null,"created_at"?: string,"created_by"?: string | null,"enquiry_id"?: string | null,"from_date"?: string,"hold_until"?: string,"id"?: string,"kind"?: string,"move_plan"?: Json | null,"note"?: string | null,"organization_id"?: string,"person_name"?: string,"phone"?: string | null,"resident_id"?: string | null,"resolved_at"?: string | null,"status"?: string,"to_date"?: string | null,"token_amount"?: number,"token_method"?: string | null,"token_received_on"?: string | null,"token_state"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bed_reservations_bed_id_building_id_fkey"
      columns: ["bed_id","building_id"]
isOneToOne: false
      referencedRelation: "bed_directory"
      referencedColumns: ["bed_id","building_id"]
    },{
      foreignKeyName: "bed_reservations_bed_id_building_id_fkey"
      columns: ["bed_id","building_id"]
isOneToOne: false
      referencedRelation: "beds"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "bed_reservations_enquiry_id_fkey"
      columns: ["enquiry_id"]
isOneToOne: false
      referencedRelation: "enquiries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bed_reservations_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "bed_reservations_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "bed_reservations_resident_id_fkey"
      columns: ["resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["resident_id"]
    },{
      foreignKeyName: "bed_reservations_resident_id_fkey"
      columns: ["resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["id"]
    }
                  ]
                },"beds": {
                  Row: {
                    "archived_at": string | null,"building_id": string,"created_at": string,"id": string,"label": string,"notes": string | null,"organization_id": string,"room_id": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"building_id": string,"created_at"?: string,"id"?: string,"label": string,"notes"?: string | null,"organization_id": string,"room_id": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"building_id"?: string,"created_at"?: string,"id"?: string,"label"?: string,"notes"?: string | null,"organization_id"?: string,"room_id"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "beds_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "beds_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "beds_room_id_building_id_fkey"
      columns: ["room_id","building_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id","building_id"]
    }
                  ]
                },"billing_rules": {
                  Row: {
                    "auto_extend_days": number | null,"building_id": string | null,"checkout_rule": string,"created_at": string,"cycle_every": number,"cycle_unit": string,"due_basis": string,"due_day_of_month": number | null,"due_month_shift": number,"due_offset_days": number,"first_period": string,"id": string,"initial_terms": number,"notes": string | null,"organization_id": string,"period_anchor": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "auto_extend_days"?: number | null,"building_id"?: string | null,"checkout_rule"?: string,"created_at"?: string,"cycle_every"?: number,"cycle_unit"?: string,"due_basis"?: string,"due_day_of_month"?: number | null,"due_month_shift"?: number,"due_offset_days"?: number,"first_period"?: string,"id"?: string,"initial_terms"?: number,"notes"?: string | null,"organization_id": string,"period_anchor"?: string,"updated_at"?: string
                  }
                  Update: {
                    "auto_extend_days"?: number | null,"building_id"?: string | null,"checkout_rule"?: string,"created_at"?: string,"cycle_every"?: number,"cycle_unit"?: string,"due_basis"?: string,"due_day_of_month"?: number | null,"due_month_shift"?: number,"due_offset_days"?: number,"first_period"?: string,"id"?: string,"initial_terms"?: number,"notes"?: string | null,"organization_id"?: string,"period_anchor"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "billing_rules_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "billing_rules_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"building_access": {
                  Row: {
                    "building_id": string,"created_at": string,"member_id": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "building_id": string,"created_at"?: string,"member_id": string,"organization_id": string
                  }
                  Update: {
                    "building_id"?: string,"created_at"?: string,"member_id"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "building_access_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "building_access_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "building_access_organization_id_member_id_fkey"
      columns: ["organization_id","member_id"]
isOneToOne: false
      referencedRelation: "org_members"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"buildings": {
                  Row: {
                    "address": string | null,"archived_at": string | null,"code": string | null,"created_at": string,"id": string,"logo_updated_at": string | null,"name": string,"notes": string | null,"organization_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"archived_at"?: string | null,"code"?: string | null,"created_at"?: string,"id"?: string,"logo_updated_at"?: string | null,"name": string,"notes"?: string | null,"organization_id": string,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"archived_at"?: string | null,"code"?: string | null,"created_at"?: string,"id"?: string,"logo_updated_at"?: string | null,"name"?: string,"notes"?: string | null,"organization_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "buildings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"catalog_items": {
                  Row: {
                    "archived_at": string | null,"bed_limit": number | null,"created_at": string,"id": string,"kind": string,"name": string,"organization_id": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"bed_limit"?: number | null,"created_at"?: string,"id"?: string,"kind": string,"name": string,"organization_id": string,"sort_order"?: number
                  }
                  Update: {
                    "archived_at"?: string | null,"bed_limit"?: number | null,"created_at"?: string,"id"?: string,"kind"?: string,"name"?: string,"organization_id"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "catalog_items_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"complaint_events": {
                  Row: {
                    "actor": string | null,"amount": number | null,"building_id": string,"complaint_id": string,"created_at": string,"from_status": string | null,"id": number,"kind": string,"note": string | null,"organization_id": string,"staff_id": string | null,"to_status": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor"?: string | null,"amount"?: number | null,"building_id": string,"complaint_id": string,"created_at"?: string,"from_status"?: string | null,"id"?: never,"kind": string,"note"?: string | null,"organization_id": string,"staff_id"?: string | null,"to_status"?: string | null
                  }
                  Update: {
                    "actor"?: string | null,"amount"?: number | null,"building_id"?: string,"complaint_id"?: string,"created_at"?: string,"from_status"?: string | null,"id"?: never,"kind"?: string,"note"?: string | null,"organization_id"?: string,"staff_id"?: string | null,"to_status"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "complaint_events_complaint_id_building_id_fkey"
      columns: ["complaint_id","building_id"]
isOneToOne: false
      referencedRelation: "complaints"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "complaint_events_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"complaints": {
                  Row: {
                    "area_id": string | null,"assigned_staff_id": string | null,"building_id": string,"category": string,"closed_at": string | null,"complaint_no": string,"cost": number | null,"created_at": string,"description": string | null,"id": string,"organization_id": string,"priority": string,"raised_by": string | null,"raised_via": string,"resident_id": string | null,"resolved_at": string | null,"room_id": string | null,"status": string,"title": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "area_id"?: string | null,"assigned_staff_id"?: string | null,"building_id": string,"category": string,"closed_at"?: string | null,"complaint_no": string,"cost"?: number | null,"created_at"?: string,"description"?: string | null,"id"?: string,"organization_id": string,"priority"?: string,"raised_by"?: string | null,"raised_via"?: string,"resident_id"?: string | null,"resolved_at"?: string | null,"room_id"?: string | null,"status"?: string,"title": string,"updated_at"?: string
                  }
                  Update: {
                    "area_id"?: string | null,"assigned_staff_id"?: string | null,"building_id"?: string,"category"?: string,"closed_at"?: string | null,"complaint_no"?: string,"cost"?: number | null,"created_at"?: string,"description"?: string | null,"id"?: string,"organization_id"?: string,"priority"?: string,"raised_by"?: string | null,"raised_via"?: string,"resident_id"?: string | null,"resolved_at"?: string | null,"room_id"?: string | null,"status"?: string,"title"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "complaints_area_id_building_id_fkey"
      columns: ["area_id","building_id"]
isOneToOne: false
      referencedRelation: "areas"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "complaints_organization_id_assigned_staff_id_fkey"
      columns: ["organization_id","assigned_staff_id"]
isOneToOne: false
      referencedRelation: "staff"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "complaints_organization_id_assigned_staff_id_fkey"
      columns: ["organization_id","assigned_staff_id"]
isOneToOne: false
      referencedRelation: "staff_summary"
      referencedColumns: ["organization_id","staff_id"]
    },{
      foreignKeyName: "complaints_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "complaints_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "complaints_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "complaints_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "complaints_room_id_building_id_fkey"
      columns: ["room_id","building_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id","building_id"]
    }
                  ]
                },"custom_field_definitions": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"entity": string,"field_type": string,"id": string,"key": string,"label": string,"options": NonNullable<Json>,"organization_id": string,"required": boolean,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"entity"?: string,"field_type": string,"id"?: string,"key": string,"label": string,"options"?: NonNullable<Json>,"organization_id": string,"required"?: boolean,"sort_order"?: number
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"entity"?: string,"field_type"?: string,"id"?: string,"key"?: string,"label"?: string,"options"?: NonNullable<Json>,"organization_id"?: string,"required"?: boolean,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "custom_field_definitions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"deposit_transactions": {
                  Row: {
                    "amount": number,"building_id": string,"created_at": string,"created_by": string | null,"id": string,"kind": string,"method": string | null,"note": string | null,"organization_id": string,"reference": string | null,"resident_id": string,"txn_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"building_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"method"?: string | null,"note"?: string | null,"organization_id": string,"reference"?: string | null,"resident_id": string,"txn_date": string
                  }
                  Update: {
                    "amount"?: number,"building_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"method"?: string | null,"note"?: string | null,"organization_id"?: string,"reference"?: string | null,"resident_id"?: string,"txn_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "deposit_transactions_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "deposit_transactions_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"document_sequences": {
                  Row: {
                    "key": string,"next_value": number,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"next_value"?: number,"organization_id": string
                  }
                  Update: {
                    "key"?: string,"next_value"?: number,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "document_sequences_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"enquiries": {
                  Row: {
                    "budget": number | null,"building_id": string | null,"created_at": string,"created_by": string | null,"expected_join_on": string | null,"follow_up_on": string | null,"id": string,"lost_reason": string | null,"name": string,"notes": string | null,"organization_id": string,"phone": string | null,"resident_id": string | null,"source": string,"status": string,"token_amount": number | null,"updated_at": string,"visit_on": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "budget"?: number | null,"building_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"expected_join_on"?: string | null,"follow_up_on"?: string | null,"id"?: string,"lost_reason"?: string | null,"name": string,"notes"?: string | null,"organization_id": string,"phone"?: string | null,"resident_id"?: string | null,"source"?: string,"status"?: string,"token_amount"?: number | null,"updated_at"?: string,"visit_on"?: string | null
                  }
                  Update: {
                    "budget"?: number | null,"building_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"expected_join_on"?: string | null,"follow_up_on"?: string | null,"id"?: string,"lost_reason"?: string | null,"name"?: string,"notes"?: string | null,"organization_id"?: string,"phone"?: string | null,"resident_id"?: string | null,"source"?: string,"status"?: string,"token_amount"?: number | null,"updated_at"?: string,"visit_on"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "enquiries_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "enquiries_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "enquiries_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "enquiries_resident_id_fkey"
      columns: ["resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["resident_id"]
    },{
      foreignKeyName: "enquiries_resident_id_fkey"
      columns: ["resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["id"]
    }
                  ]
                },"expense_categories": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"id": string,"name": string,"organization_id": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"name": string,"organization_id": string,"sort_order"?: number
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"name"?: string,"organization_id"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "expense_categories_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"expenses": {
                  Row: {
                    "amount": number,"building_id": string | null,"category_id": string,"created_at": string,"created_by": string | null,"expense_date": string,"id": string,"method": string,"note": string | null,"organization_id": string,"recurring_id": string | null,"recurring_month": string | null,"reference": string | null,"title": string,"vendor": string | null,"void_reason": string | null,"voided_at": string | null,"voided_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"building_id"?: string | null,"category_id": string,"created_at"?: string,"created_by"?: string | null,"expense_date": string,"id"?: string,"method": string,"note"?: string | null,"organization_id": string,"recurring_id"?: string | null,"recurring_month"?: string | null,"reference"?: string | null,"title": string,"vendor"?: string | null,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"building_id"?: string | null,"category_id"?: string,"created_at"?: string,"created_by"?: string | null,"expense_date"?: string,"id"?: string,"method"?: string,"note"?: string | null,"organization_id"?: string,"recurring_id"?: string | null,"recurring_month"?: string | null,"reference"?: string | null,"title"?: string,"vendor"?: string | null,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "expenses_organization_fk"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "expenses_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "expenses_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "expenses_organization_id_category_id_fkey"
      columns: ["organization_id","category_id"]
isOneToOne: false
      referencedRelation: "expense_categories"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "expenses_organization_id_recurring_id_fkey"
      columns: ["organization_id","recurring_id"]
isOneToOne: false
      referencedRelation: "recurring_expenses"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"fee_adjustments": {
                  Row: {
                    "amount": number,"building_id": string,"created_at": string,"created_by": string | null,"due_id": string,"id": string,"kind": string,"organization_id": string,"reason": string,"resident_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"building_id": string,"created_at"?: string,"created_by"?: string | null,"due_id": string,"id"?: string,"kind": string,"organization_id": string,"reason": string,"resident_id": string
                  }
                  Update: {
                    "amount"?: number,"building_id"?: string,"created_at"?: string,"created_by"?: string | null,"due_id"?: string,"id"?: string,"kind"?: string,"organization_id"?: string,"reason"?: string,"resident_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fee_adjustments_due_id_building_id_fkey"
      columns: ["due_id","building_id"]
isOneToOne: false
      referencedRelation: "due_balances"
      referencedColumns: ["due_id","building_id"]
    },{
      foreignKeyName: "fee_adjustments_due_id_building_id_fkey"
      columns: ["due_id","building_id"]
isOneToOne: false
      referencedRelation: "fee_dues"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "fee_adjustments_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "fee_adjustments_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"fee_dues": {
                  Row: {
                    "amount": number,"assignment_id": string | null,"building_id": string,"created_at": string,"created_by": string | null,"due_date": string,"id": string,"label": string,"organization_id": string,"period_end": string | null,"period_start": string,"resident_id": string,"term_no": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"assignment_id"?: string | null,"building_id": string,"created_at"?: string,"created_by"?: string | null,"due_date": string,"id"?: string,"label": string,"organization_id": string,"period_end"?: string | null,"period_start": string,"resident_id": string,"term_no"?: number | null
                  }
                  Update: {
                    "amount"?: number,"assignment_id"?: string | null,"building_id"?: string,"created_at"?: string,"created_by"?: string | null,"due_date"?: string,"id"?: string,"label"?: string,"organization_id"?: string,"period_end"?: string | null,"period_start"?: string,"resident_id"?: string,"term_no"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "fee_dues_assignment_id_building_id_fkey"
      columns: ["assignment_id","building_id"]
isOneToOne: false
      referencedRelation: "resident_fee_assignments"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "fee_dues_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "fee_dues_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"fee_plans": {
                  Row: {
                    "amount": number,"archived_at": string | null,"building_id": string | null,"created_at": string,"cycle_every": number | null,"cycle_mode": string,"cycle_unit": string | null,"id": string,"name": string,"notes": string | null,"organization_id": string,"period_months": number | null,"service": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"archived_at"?: string | null,"building_id"?: string | null,"created_at"?: string,"cycle_every"?: number | null,"cycle_mode": string,"cycle_unit"?: string | null,"id"?: string,"name": string,"notes"?: string | null,"organization_id": string,"period_months"?: number | null,"service"?: string,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"archived_at"?: string | null,"building_id"?: string | null,"created_at"?: string,"cycle_every"?: number | null,"cycle_mode"?: string,"cycle_unit"?: string | null,"id"?: string,"name"?: string,"notes"?: string | null,"organization_id"?: string,"period_months"?: number | null,"service"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fee_plans_organization_fk"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "fee_plans_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "fee_plans_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"floors": {
                  Row: {
                    "archived_at": string | null,"building_id": string,"created_at": string,"id": string,"label": string,"notes": string | null,"organization_id": string,"sort_order": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"building_id": string,"created_at"?: string,"id"?: string,"label": string,"notes"?: string | null,"organization_id": string,"sort_order"?: number,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"building_id"?: string,"created_at"?: string,"id"?: string,"label"?: string,"notes"?: string | null,"organization_id"?: string,"sort_order"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "floors_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "floors_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"import_batches": {
                  Row: {
                    "batch_key": string,"building_id": string,"created_at": string,"created_by": string | null,"id": string,"organization_id": string,"row_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "batch_key": string,"building_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"row_count": number
                  }
                  Update: {
                    "batch_key"?: string,"building_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"row_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "import_batches_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "import_batches_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"inventory_events": {
                  Row: {
                    "actor": string | null,"building_id": string,"condition_after": string | null,"condition_before": string | null,"created_at": string,"event_type": string,"id": number,"item_id": string,"organization_id": string,"quantity_after": number | null,"quantity_before": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "actor"?: string | null,"building_id": string,"condition_after"?: string | null,"condition_before"?: string | null,"created_at"?: string,"event_type": string,"id"?: never,"item_id": string,"organization_id": string,"quantity_after"?: number | null,"quantity_before"?: number | null
                  }
                  Update: {
                    "actor"?: string | null,"building_id"?: string,"condition_after"?: string | null,"condition_before"?: string | null,"created_at"?: string,"event_type"?: string,"id"?: never,"item_id"?: string,"organization_id"?: string,"quantity_after"?: number | null,"quantity_before"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_events_item_id_fkey"
      columns: ["item_id"]
isOneToOne: false
      referencedRelation: "inventory_items"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "inventory_events_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"inventory_items": {
                  Row: {
                    "archived_at": string | null,"area_id": string | null,"bed_id": string | null,"building_id": string,"condition": string,"created_at": string,"floor_id": string | null,"id": string,"item_type_id": string,"notes": string | null,"organization_id": string,"purchase_date": string | null,"quantity": number,"room_id": string | null,"serial_no": string | null,"updated_at": string,"warranty_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"area_id"?: string | null,"bed_id"?: string | null,"building_id": string,"condition"?: string,"created_at"?: string,"floor_id"?: string | null,"id"?: string,"item_type_id": string,"notes"?: string | null,"organization_id": string,"purchase_date"?: string | null,"quantity"?: number,"room_id"?: string | null,"serial_no"?: string | null,"updated_at"?: string,"warranty_until"?: string | null
                  }
                  Update: {
                    "archived_at"?: string | null,"area_id"?: string | null,"bed_id"?: string | null,"building_id"?: string,"condition"?: string,"created_at"?: string,"floor_id"?: string | null,"id"?: string,"item_type_id"?: string,"notes"?: string | null,"organization_id"?: string,"purchase_date"?: string | null,"quantity"?: number,"room_id"?: string | null,"serial_no"?: string | null,"updated_at"?: string,"warranty_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "inventory_items_area_id_building_id_fkey"
      columns: ["area_id","building_id"]
isOneToOne: false
      referencedRelation: "areas"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "inventory_items_bed_id_building_id_fkey"
      columns: ["bed_id","building_id"]
isOneToOne: false
      referencedRelation: "bed_directory"
      referencedColumns: ["bed_id","building_id"]
    },{
      foreignKeyName: "inventory_items_bed_id_building_id_fkey"
      columns: ["bed_id","building_id"]
isOneToOne: false
      referencedRelation: "beds"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "inventory_items_floor_id_building_id_fkey"
      columns: ["floor_id","building_id"]
isOneToOne: false
      referencedRelation: "floors"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "inventory_items_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "inventory_items_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "inventory_items_organization_id_item_type_id_fkey"
      columns: ["organization_id","item_type_id"]
isOneToOne: false
      referencedRelation: "catalog_items"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "inventory_items_room_id_building_id_fkey"
      columns: ["room_id","building_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id","building_id"]
    }
                  ]
                },"login_throttle": {
                  Row: {
                    "fails": number,"locked_until": string | null,"login_key": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "fails"?: number,"locked_until"?: string | null,"login_key": string,"updated_at"?: string
                  }
                  Update: {
                    "fails"?: number,"locked_until"?: string | null,"login_key"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"mess_changes": {
                  Row: {
                    "building_id": string | null,"closed": boolean,"created_at": string,"created_by": string | null,"ends_at": string | null,"id": string,"items": string | null,"note": string | null,"on_date": string,"organization_id": string,"slot_id": string,"starts_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "building_id"?: string | null,"closed"?: boolean,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"id"?: string,"items"?: string | null,"note"?: string | null,"on_date": string,"organization_id": string,"slot_id": string,"starts_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "building_id"?: string | null,"closed"?: boolean,"created_at"?: string,"created_by"?: string | null,"ends_at"?: string | null,"id"?: string,"items"?: string | null,"note"?: string | null,"on_date"?: string,"organization_id"?: string,"slot_id"?: string,"starts_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mess_changes_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "mess_changes_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "mess_changes_organization_id_slot_id_fkey"
      columns: ["organization_id","slot_id"]
isOneToOne: false
      referencedRelation: "mess_slots"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"mess_menus": {
                  Row: {
                    "building_id": string | null,"created_at": string,"id": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "building_id"?: string | null,"created_at"?: string,"id"?: string,"organization_id": string
                  }
                  Update: {
                    "building_id"?: string | null,"created_at"?: string,"id"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mess_menus_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "mess_menus_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "mess_menus_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"mess_slots": {
                  Row: {
                    "created_at": string,"ends_at": string,"id": string,"menu_id": string,"name": string,"organization_id": string,"starts_at": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"ends_at": string,"id"?: string,"menu_id": string,"name": string,"organization_id": string,"starts_at": string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"ends_at"?: string,"id"?: string,"menu_id"?: string,"name"?: string,"organization_id"?: string,"starts_at"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "mess_slots_organization_id_menu_id_fkey"
      columns: ["organization_id","menu_id"]
isOneToOne: false
      referencedRelation: "mess_menus"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"mess_weekly": {
                  Row: {
                    "closed": boolean,"id": string,"items": string | null,"organization_id": string,"slot_id": string,"updated_at": string,"weekday": number
                  }
                  ComputedFields: never
                  Insert: {
                    "closed"?: boolean,"id"?: string,"items"?: string | null,"organization_id": string,"slot_id": string,"updated_at"?: string,"weekday": number
                  }
                  Update: {
                    "closed"?: boolean,"id"?: string,"items"?: string | null,"organization_id"?: string,"slot_id"?: string,"updated_at"?: string,"weekday"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "mess_weekly_organization_id_slot_id_fkey"
      columns: ["organization_id","slot_id"]
isOneToOne: false
      referencedRelation: "mess_slots"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "body": string | null,"created_at": string,"dedupe_key": string | null,"id": string,"kind": string,"link": string | null,"organization_id": string,"read_at": string | null,"recipient": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"dedupe_key"?: string | null,"id"?: string,"kind": string,"link"?: string | null,"organization_id": string,"read_at"?: string | null,"recipient": string,"title": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"dedupe_key"?: string | null,"id"?: string,"kind"?: string,"link"?: string | null,"organization_id"?: string,"read_at"?: string | null,"recipient"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_recipient_fkey"
      columns: ["recipient"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"org_members": {
                  Row: {
                    "created_at": string,"id": string,"organization_id": string,"profile_id": string,"role_id": string,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"organization_id": string,"profile_id": string,"role_id": string,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"organization_id"?: string,"profile_id"?: string,"role_id"?: string,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "org_members_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "org_members_organization_id_role_id_fkey"
      columns: ["organization_id","role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "org_members_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"organizations": {
                  Row: {
                    "address": string | null,"avg_strength": number | null,"bed_limit": number | null,"city": string | null,"created_at": string,"created_by": string | null,"currency": string,"expected_building_count": number | null,"id": string,"logo_updated_at": string | null,"name": string,"phone": string | null,"pincode": string | null,"plan": string,"plan_until": string | null,"receipt_note": string | null,"slug": string,"state": string | null,"status": string,"timezone": string,"updated_at": string,"upi_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"avg_strength"?: number | null,"bed_limit"?: number | null,"city"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"expected_building_count"?: number | null,"id"?: string,"logo_updated_at"?: string | null,"name": string,"phone"?: string | null,"pincode"?: string | null,"plan"?: string,"plan_until"?: string | null,"receipt_note"?: string | null,"slug": string,"state"?: string | null,"status"?: string,"timezone"?: string,"updated_at"?: string,"upi_id"?: string | null
                  }
                  Update: {
                    "address"?: string | null,"avg_strength"?: number | null,"bed_limit"?: number | null,"city"?: string | null,"created_at"?: string,"created_by"?: string | null,"currency"?: string,"expected_building_count"?: number | null,"id"?: string,"logo_updated_at"?: string | null,"name"?: string,"phone"?: string | null,"pincode"?: string | null,"plan"?: string,"plan_until"?: string | null,"receipt_note"?: string | null,"slug"?: string,"state"?: string | null,"status"?: string,"timezone"?: string,"updated_at"?: string,"upi_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "organizations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_accounts": {
                  Row: {
                    "account_number": string | null,"archived_at": string | null,"bank_name": string | null,"building_id": string | null,"created_at": string,"created_by": string | null,"enabled": boolean,"holder_name": string | null,"id": string,"ifsc": string | null,"instructions": string | null,"kind": string,"label": string,"organization_id": string,"phone": string | null,"proof_rule": string,"qr_version": string | null,"questions": NonNullable<Json>,"sort_order": number,"updated_at": string,"upi_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_number"?: string | null,"archived_at"?: string | null,"bank_name"?: string | null,"building_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"enabled"?: boolean,"holder_name"?: string | null,"id"?: string,"ifsc"?: string | null,"instructions"?: string | null,"kind": string,"label": string,"organization_id": string,"phone"?: string | null,"proof_rule"?: string,"qr_version"?: string | null,"questions"?: NonNullable<Json>,"sort_order"?: number,"updated_at"?: string,"upi_id"?: string | null
                  }
                  Update: {
                    "account_number"?: string | null,"archived_at"?: string | null,"bank_name"?: string | null,"building_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"enabled"?: boolean,"holder_name"?: string | null,"id"?: string,"ifsc"?: string | null,"instructions"?: string | null,"kind"?: string,"label"?: string,"organization_id"?: string,"phone"?: string | null,"proof_rule"?: string,"qr_version"?: string | null,"questions"?: NonNullable<Json>,"sort_order"?: number,"updated_at"?: string,"upi_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_accounts_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "payment_accounts_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "payment_accounts_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_allocations": {
                  Row: {
                    "amount": number,"building_id": string,"created_at": string,"due_id": string,"id": string,"organization_id": string,"payment_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"building_id": string,"created_at"?: string,"due_id": string,"id"?: string,"organization_id": string,"payment_id": string
                  }
                  Update: {
                    "amount"?: number,"building_id"?: string,"created_at"?: string,"due_id"?: string,"id"?: string,"organization_id"?: string,"payment_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_allocations_due_fkey"
      columns: ["organization_id","due_id"]
isOneToOne: false
      referencedRelation: "due_balances"
      referencedColumns: ["organization_id","due_id"]
    },{
      foreignKeyName: "payment_allocations_due_fkey"
      columns: ["organization_id","due_id"]
isOneToOne: false
      referencedRelation: "fee_dues"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "payment_allocations_payment_id_building_id_fkey"
      columns: ["payment_id","building_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id","building_id"]
    }
                  ]
                },"payment_settings": {
                  Row: {
                    "building_id": string,"organization_id": string,"updated_at": string,"use_shared": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "building_id": string,"organization_id": string,"updated_at"?: string,"use_shared"?: boolean
                  }
                  Update: {
                    "building_id"?: string,"organization_id"?: string,"updated_at"?: string,"use_shared"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_settings_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "payment_settings_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"payment_submissions": {
                  Row: {
                    "account_id": string,"account_info": NonNullable<Json>,"amount": number,"answers": NonNullable<Json>,"building_id": string,"created_at": string,"id": string,"method": string,"note": string | null,"organization_id": string,"paid_on": string,"payment_id": string | null,"proof_id": string | null,"purpose": string,"reject_reason": string | null,"resident_id": string,"reviewed_at": string | null,"reviewed_by": string | null,"status": string,"submitted_by": string,"utr": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_id": string,"account_info": NonNullable<Json>,"amount": number,"answers"?: NonNullable<Json>,"building_id": string,"created_at"?: string,"id": string,"method": string,"note"?: string | null,"organization_id": string,"paid_on": string,"payment_id"?: string | null,"proof_id"?: string | null,"purpose": string,"reject_reason"?: string | null,"resident_id": string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"submitted_by"?: string,"utr": string
                  }
                  Update: {
                    "account_id"?: string,"account_info"?: NonNullable<Json>,"amount"?: number,"answers"?: NonNullable<Json>,"building_id"?: string,"created_at"?: string,"id"?: string,"method"?: string,"note"?: string | null,"organization_id"?: string,"paid_on"?: string,"payment_id"?: string | null,"proof_id"?: string | null,"purpose"?: string,"reject_reason"?: string | null,"resident_id"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string,"submitted_by"?: string,"utr"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_submissions_organization_id_account_id_fkey"
      columns: ["organization_id","account_id"]
isOneToOne: false
      referencedRelation: "payment_accounts"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "payment_submissions_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "payment_submissions_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "payment_submissions_organization_id_payment_id_fkey"
      columns: ["organization_id","payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "payment_submissions_organization_id_resident_id_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "payment_submissions_organization_id_resident_id_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"payments": {
                  Row: {
                    "amount": number,"building_id": string,"created_at": string,"id": string,"idempotency_key": string | null,"method": string,"note": string | null,"organization_id": string,"paid_on": string,"receipt_no": string,"received_by": string | null,"reference": string | null,"resident_id": string,"reverse_reason": string | null,"reversed_at": string | null,"reversed_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"building_id": string,"created_at"?: string,"id"?: string,"idempotency_key"?: string | null,"method": string,"note"?: string | null,"organization_id": string,"paid_on": string,"receipt_no": string,"received_by"?: string | null,"reference"?: string | null,"resident_id": string,"reverse_reason"?: string | null,"reversed_at"?: string | null,"reversed_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"building_id"?: string,"created_at"?: string,"id"?: string,"idempotency_key"?: string | null,"method"?: string,"note"?: string | null,"organization_id"?: string,"paid_on"?: string,"receipt_no"?: string,"received_by"?: string | null,"reference"?: string | null,"resident_id"?: string,"reverse_reason"?: string | null,"reversed_at"?: string | null,"reversed_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "payments_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"permissions": {
                  Row: {
                    "description": string,"key": string
                  }
                  ComputedFields: never
                  Insert: {
                    "description": string,"key": string
                  }
                  Update: {
                    "description"?: string,"key"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"full_name": string,"id": string,"is_platform_admin": boolean,"login_id": string,"must_change_password": boolean,"phone": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"full_name": string,"id": string,"is_platform_admin"?: boolean,"login_id": string,"must_change_password"?: boolean,"phone"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"full_name"?: string,"id"?: string,"is_platform_admin"?: boolean,"login_id"?: string,"must_change_password"?: boolean,"phone"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"recurring_expenses": {
                  Row: {
                    "active": boolean,"amount": number,"building_id": string | null,"category_id": string,"created_at": string,"day_of_month": number,"every_months": number,"id": string,"method": string,"notes": string | null,"organization_id": string,"start_month": string,"title": string,"updated_at": string,"vendor": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "active"?: boolean,"amount": number,"building_id"?: string | null,"category_id": string,"created_at"?: string,"day_of_month"?: number,"every_months"?: number,"id"?: string,"method"?: string,"notes"?: string | null,"organization_id": string,"start_month"?: string,"title": string,"updated_at"?: string,"vendor"?: string | null
                  }
                  Update: {
                    "active"?: boolean,"amount"?: number,"building_id"?: string | null,"category_id"?: string,"created_at"?: string,"day_of_month"?: number,"every_months"?: number,"id"?: string,"method"?: string,"notes"?: string | null,"organization_id"?: string,"start_month"?: string,"title"?: string,"updated_at"?: string,"vendor"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "recurring_expenses_organization_fk"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "recurring_expenses_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "recurring_expenses_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "recurring_expenses_organization_id_category_id_fkey"
      columns: ["organization_id","category_id"]
isOneToOne: false
      referencedRelation: "expense_categories"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"resident_announcements": {
                  Row: {
                    "archived_at": string | null,"body": string,"building_id": string | null,"created_at": string,"created_by": string | null,"id": string,"organization_id": string,"title": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"body": string,"building_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id": string,"title": string
                  }
                  Update: {
                    "archived_at"?: string | null,"body"?: string,"building_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"organization_id"?: string,"title"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "resident_announcements_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "resident_announcements_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "resident_announcements_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "resident_announcements_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"resident_bed_change_requests": {
                  Row: {
                    "building_id": string,"created_at": string,"id": string,"manager_note": string | null,"organization_id": string,"preferred_room": string | null,"reason": string,"resident_id": string,"reviewed_at": string | null,"reviewed_by": string | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "building_id": string,"created_at"?: string,"id"?: string,"manager_note"?: string | null,"organization_id": string,"preferred_room"?: string | null,"reason": string,"resident_id": string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string
                  }
                  Update: {
                    "building_id"?: string,"created_at"?: string,"id"?: string,"manager_note"?: string | null,"organization_id"?: string,"preferred_room"?: string | null,"reason"?: string,"resident_id"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "resident_bed_change_requests_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "resident_bed_change_requests_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "resident_bed_change_requests_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "resident_bed_change_requests_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "resident_bed_change_requests_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"resident_fee_assignments": {
                  Row: {
                    "amount": number,"auto_extend_days": number | null,"building_id": string,"checkout_rule": string,"created_at": string,"created_by": string | null,"cycle_every": number | null,"cycle_unit": string | null,"due_basis": string,"due_day_of_month": number | null,"due_month_shift": number,"due_offset_days": number,"ended_on": string | null,"first_period": string,"id": string,"label": string,"organization_id": string,"period_anchor": string,"period_months": number | null,"plan_id": string | null,"rate_from": string | null,"replaces": string | null,"resident_id": string,"service": string,"start_date": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"auto_extend_days"?: number | null,"building_id": string,"checkout_rule"?: string,"created_at"?: string,"created_by"?: string | null,"cycle_every"?: number | null,"cycle_unit"?: string | null,"due_basis"?: string,"due_day_of_month"?: number | null,"due_month_shift"?: number,"due_offset_days"?: number,"ended_on"?: string | null,"first_period"?: string,"id"?: string,"label": string,"organization_id": string,"period_anchor"?: string,"period_months"?: number | null,"plan_id"?: string | null,"rate_from"?: string | null,"replaces"?: string | null,"resident_id": string,"service"?: string,"start_date": string,"status"?: string
                  }
                  Update: {
                    "amount"?: number,"auto_extend_days"?: number | null,"building_id"?: string,"checkout_rule"?: string,"created_at"?: string,"created_by"?: string | null,"cycle_every"?: number | null,"cycle_unit"?: string | null,"due_basis"?: string,"due_day_of_month"?: number | null,"due_month_shift"?: number,"due_offset_days"?: number,"ended_on"?: string | null,"first_period"?: string,"id"?: string,"label"?: string,"organization_id"?: string,"period_anchor"?: string,"period_months"?: number | null,"plan_id"?: string | null,"rate_from"?: string | null,"replaces"?: string | null,"resident_id"?: string,"service"?: string,"start_date"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "resident_fee_assignments_organization_id_plan_id_fkey"
      columns: ["organization_id","plan_id"]
isOneToOne: false
      referencedRelation: "fee_plans"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "resident_fee_assignments_replaces_fkey"
      columns: ["replaces"]
isOneToOne: false
      referencedRelation: "resident_fee_assignments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "resident_fee_assignments_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "resident_fee_assignments_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"resident_logins": {
                  Row: {
                    "building_id": string,"created_at": string,"created_by": string | null,"organization_id": string,"profile_id": string,"resident_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "building_id": string,"created_at"?: string,"created_by"?: string | null,"organization_id": string,"profile_id": string,"resident_id": string
                  }
                  Update: {
                    "building_id"?: string,"created_at"?: string,"created_by"?: string | null,"organization_id"?: string,"profile_id"?: string,"resident_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "resident_logins_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "resident_logins_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "resident_logins_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"resident_moves": {
                  Row: {
                    "created_at": string,"created_by": string | null,"fees": NonNullable<Json>,"from_building_id": string,"from_label": string | null,"id": string,"kind": string,"moved_on": string,"note": string | null,"organization_id": string,"resident_id": string,"to_building_id": string,"to_label": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"fees"?: NonNullable<Json>,"from_building_id": string,"from_label"?: string | null,"id"?: string,"kind": string,"moved_on": string,"note"?: string | null,"organization_id": string,"resident_id": string,"to_building_id": string,"to_label"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"fees"?: NonNullable<Json>,"from_building_id"?: string,"from_label"?: string | null,"id"?: string,"kind"?: string,"moved_on"?: string,"note"?: string | null,"organization_id"?: string,"resident_id"?: string,"to_building_id"?: string,"to_label"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "resident_moves_organization_id_from_building_id_fkey"
      columns: ["organization_id","from_building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "resident_moves_organization_id_from_building_id_fkey"
      columns: ["organization_id","from_building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "resident_moves_organization_id_resident_id_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "resident_moves_organization_id_resident_id_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "resident_moves_organization_id_to_building_id_fkey"
      columns: ["organization_id","to_building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "resident_moves_organization_id_to_building_id_fkey"
      columns: ["organization_id","to_building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"resident_portal_permissions": {
                  Row: {
                    "editable": boolean,"field_key": string,"organization_id": string,"updated_at": string,"updated_by": string | null,"visible": boolean
                  }
                  ComputedFields: never
                  Insert: {
                    "editable"?: boolean,"field_key": string,"organization_id": string,"updated_at"?: string,"updated_by"?: string | null,"visible"?: boolean
                  }
                  Update: {
                    "editable"?: boolean,"field_key"?: string,"organization_id"?: string,"updated_at"?: string,"updated_by"?: string | null,"visible"?: boolean
                  }
                  Relationships: [
                    {
      foreignKeyName: "resident_portal_permissions_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "resident_portal_permissions_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"resident_types": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"id": string,"includes_food": boolean,"includes_stay": boolean,"name": string,"organization_id": string,"sort_order": number
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"includes_food"?: boolean,"includes_stay"?: boolean,"name": string,"organization_id": string,"sort_order"?: number
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"id"?: string,"includes_food"?: boolean,"includes_stay"?: boolean,"name"?: string,"organization_id"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "resident_types_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"residents": {
                  Row: {
                    "address": string | null,"alt_phone": string | null,"archived_at": string | null,"building_id": string,"code": string | null,"created_at": string,"custom": NonNullable<Json>,"full_name": string,"guardian_name": string | null,"guardian_phone": string | null,"id": string,"join_date": string,"left_on": string | null,"notes": string | null,"notice_note": string | null,"notice_on": string | null,"organization_id": string,"phone": string | null,"photo_updated_at": string | null,"planned_leave_on": string | null,"resident_type_id": string,"status": string,"stay_until": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address"?: string | null,"alt_phone"?: string | null,"archived_at"?: string | null,"building_id": string,"code"?: string | null,"created_at"?: string,"custom"?: NonNullable<Json>,"full_name": string,"guardian_name"?: string | null,"guardian_phone"?: string | null,"id"?: string,"join_date"?: string,"left_on"?: string | null,"notes"?: string | null,"notice_note"?: string | null,"notice_on"?: string | null,"organization_id": string,"phone"?: string | null,"photo_updated_at"?: string | null,"planned_leave_on"?: string | null,"resident_type_id": string,"status"?: string,"stay_until"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "address"?: string | null,"alt_phone"?: string | null,"archived_at"?: string | null,"building_id"?: string,"code"?: string | null,"created_at"?: string,"custom"?: NonNullable<Json>,"full_name"?: string,"guardian_name"?: string | null,"guardian_phone"?: string | null,"id"?: string,"join_date"?: string,"left_on"?: string | null,"notes"?: string | null,"notice_note"?: string | null,"notice_on"?: string | null,"organization_id"?: string,"phone"?: string | null,"photo_updated_at"?: string | null,"planned_leave_on"?: string | null,"resident_type_id"?: string,"status"?: string,"stay_until"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "residents_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "residents_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "residents_organization_id_resident_type_id_fkey"
      columns: ["organization_id","resident_type_id"]
isOneToOne: false
      referencedRelation: "resident_types"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"role_permissions": {
                  Row: {
                    "organization_id": string,"permission_key": string,"role_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "organization_id": string,"permission_key": string,"role_id": string
                  }
                  Update: {
                    "organization_id"?: string,"permission_key"?: string,"role_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "role_permissions_organization_id_role_id_fkey"
      columns: ["organization_id","role_id"]
isOneToOne: false
      referencedRelation: "roles"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "role_permissions_permission_key_fkey"
      columns: ["permission_key"]
isOneToOne: false
      referencedRelation: "permissions"
      referencedColumns: ["key"]
    }
                  ]
                },"roles": {
                  Row: {
                    "created_at": string,"id": string,"is_owner": boolean,"name": string,"organization_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_owner"?: boolean,"name": string,"organization_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_owner"?: boolean,"name"?: string,"organization_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "roles_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"rooms": {
                  Row: {
                    "archived_at": string | null,"building_id": string,"category_id": string | null,"created_at": string,"custom": NonNullable<Json>,"floor_id": string,"id": string,"label": string,"notes": string | null,"organization_id": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"building_id": string,"category_id"?: string | null,"created_at"?: string,"custom"?: NonNullable<Json>,"floor_id": string,"id"?: string,"label": string,"notes"?: string | null,"organization_id": string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"building_id"?: string,"category_id"?: string | null,"created_at"?: string,"custom"?: NonNullable<Json>,"floor_id"?: string,"id"?: string,"label"?: string,"notes"?: string | null,"organization_id"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "rooms_floor_id_building_id_fkey"
      columns: ["floor_id","building_id"]
isOneToOne: false
      referencedRelation: "floors"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "rooms_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "rooms_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "rooms_organization_id_category_id_fkey"
      columns: ["organization_id","category_id"]
isOneToOne: false
      referencedRelation: "catalog_items"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"salary_payments": {
                  Row: {
                    "advance_recovered": number,"created_at": string,"deductions": number,"gross_amount": number,"id": string,"method": string,"net_amount": number,"note": string | null,"organization_id": string,"paid_by": string | null,"paid_on": string,"reference": string | null,"reverse_reason": string | null,"reversed_at": string | null,"reversed_by": string | null,"salary_month": string,"staff_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "advance_recovered"?: number,"created_at"?: string,"deductions"?: number,"gross_amount": number,"id"?: string,"method": string,"net_amount": number,"note"?: string | null,"organization_id": string,"paid_by"?: string | null,"paid_on": string,"reference"?: string | null,"reverse_reason"?: string | null,"reversed_at"?: string | null,"reversed_by"?: string | null,"salary_month": string,"staff_id": string
                  }
                  Update: {
                    "advance_recovered"?: number,"created_at"?: string,"deductions"?: number,"gross_amount"?: number,"id"?: string,"method"?: string,"net_amount"?: number,"note"?: string | null,"organization_id"?: string,"paid_by"?: string | null,"paid_on"?: string,"reference"?: string | null,"reverse_reason"?: string | null,"reversed_at"?: string | null,"reversed_by"?: string | null,"salary_month"?: string,"staff_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "salary_payments_organization_id_staff_id_fkey"
      columns: ["organization_id","staff_id"]
isOneToOne: false
      referencedRelation: "staff"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "salary_payments_organization_id_staff_id_fkey"
      columns: ["organization_id","staff_id"]
isOneToOne: false
      referencedRelation: "staff_summary"
      referencedColumns: ["organization_id","staff_id"]
    }
                  ]
                },"staff": {
                  Row: {
                    "archived_at": string | null,"created_at": string,"full_name": string,"id": string,"job_title": string,"joining_date": string,"leaving_date": string | null,"notes": string | null,"organization_id": string,"phone": string | null,"profile_id": string | null,"status": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "archived_at"?: string | null,"created_at"?: string,"full_name": string,"id"?: string,"job_title": string,"joining_date"?: string,"leaving_date"?: string | null,"notes"?: string | null,"organization_id": string,"phone"?: string | null,"profile_id"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Update: {
                    "archived_at"?: string | null,"created_at"?: string,"full_name"?: string,"id"?: string,"job_title"?: string,"joining_date"?: string,"leaving_date"?: string | null,"notes"?: string | null,"organization_id"?: string,"phone"?: string | null,"profile_id"?: string | null,"status"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_advances": {
                  Row: {
                    "amount": number,"created_at": string,"created_by": string | null,"id": string,"kind": string,"method": string | null,"note": string | null,"organization_id": string,"reference": string | null,"salary_payment_id": string | null,"staff_id": string,"txn_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind": string,"method"?: string | null,"note"?: string | null,"organization_id": string,"reference"?: string | null,"salary_payment_id"?: string | null,"staff_id": string,"txn_date": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: string,"kind"?: string,"method"?: string | null,"note"?: string | null,"organization_id"?: string,"reference"?: string | null,"salary_payment_id"?: string | null,"staff_id"?: string,"txn_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_advances_organization_id_salary_payment_id_fkey"
      columns: ["organization_id","salary_payment_id"]
isOneToOne: false
      referencedRelation: "salary_payments"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "staff_advances_organization_id_staff_id_fkey"
      columns: ["organization_id","staff_id"]
isOneToOne: false
      referencedRelation: "staff"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "staff_advances_organization_id_staff_id_fkey"
      columns: ["organization_id","staff_id"]
isOneToOne: false
      referencedRelation: "staff_summary"
      referencedColumns: ["organization_id","staff_id"]
    }
                  ]
                },"staff_buildings": {
                  Row: {
                    "building_id": string,"created_at": string,"organization_id": string,"staff_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "building_id": string,"created_at"?: string,"organization_id": string,"staff_id": string
                  }
                  Update: {
                    "building_id"?: string,"created_at"?: string,"organization_id"?: string,"staff_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_buildings_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "staff_buildings_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "staff_buildings_organization_id_staff_id_fkey"
      columns: ["organization_id","staff_id"]
isOneToOne: false
      referencedRelation: "staff"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "staff_buildings_organization_id_staff_id_fkey"
      columns: ["organization_id","staff_id"]
isOneToOne: false
      referencedRelation: "staff_summary"
      referencedColumns: ["organization_id","staff_id"]
    }
                  ]
                },"staff_pay_rates": {
                  Row: {
                    "created_at": string,"created_by": string | null,"effective_from": string,"id": string,"monthly_salary": number,"note": string | null,"organization_id": string,"staff_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"effective_from": string,"id"?: string,"monthly_salary": number,"note"?: string | null,"organization_id": string,"staff_id": string
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"effective_from"?: string,"id"?: string,"monthly_salary"?: number,"note"?: string | null,"organization_id"?: string,"staff_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_pay_rates_organization_id_staff_id_fkey"
      columns: ["organization_id","staff_id"]
isOneToOne: false
      referencedRelation: "staff"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "staff_pay_rates_organization_id_staff_id_fkey"
      columns: ["organization_id","staff_id"]
isOneToOne: false
      referencedRelation: "staff_summary"
      referencedColumns: ["organization_id","staff_id"]
    }
                  ]
                },"stay_renewals": {
                  Row: {
                    "building_id": string,"created_at": string,"created_by": string | null,"id": string,"manager_note": string | null,"move_on": string | null,"new_bed_id": string | null,"new_rent": number | null,"new_until": string | null,"note": string | null,"old_rent": number | null,"old_until": string | null,"organization_id": string,"preferred_bed": string | null,"rent_from": string | null,"resident_id": string,"reviewed_at": string | null,"reviewed_by": string | null,"same_bed": boolean,"source": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "building_id": string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"manager_note"?: string | null,"move_on"?: string | null,"new_bed_id"?: string | null,"new_rent"?: number | null,"new_until"?: string | null,"note"?: string | null,"old_rent"?: number | null,"old_until"?: string | null,"organization_id": string,"preferred_bed"?: string | null,"rent_from"?: string | null,"resident_id": string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"same_bed"?: boolean,"source": string,"status"?: string
                  }
                  Update: {
                    "building_id"?: string,"created_at"?: string,"created_by"?: string | null,"id"?: string,"manager_note"?: string | null,"move_on"?: string | null,"new_bed_id"?: string | null,"new_rent"?: number | null,"new_until"?: string | null,"note"?: string | null,"old_rent"?: number | null,"old_until"?: string | null,"organization_id"?: string,"preferred_bed"?: string | null,"rent_from"?: string | null,"resident_id"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"same_bed"?: boolean,"source"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stay_renewals_new_bed_id_fkey"
      columns: ["new_bed_id"]
isOneToOne: false
      referencedRelation: "bed_directory"
      referencedColumns: ["bed_id"]
    },{
      foreignKeyName: "stay_renewals_new_bed_id_fkey"
      columns: ["new_bed_id"]
isOneToOne: false
      referencedRelation: "beds"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "stay_renewals_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "stay_renewals_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "stay_renewals_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "stay_renewals_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"stays": {
                  Row: {
                    "bed_id": string,"building_id": string,"created_at": string,"created_by": string | null,"end_date": string | null,"id": string,"organization_id": string,"resident_id": string,"start_date": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bed_id": string,"building_id": string,"created_at"?: string,"created_by"?: string | null,"end_date"?: string | null,"id"?: string,"organization_id": string,"resident_id": string,"start_date": string
                  }
                  Update: {
                    "bed_id"?: string,"building_id"?: string,"created_at"?: string,"created_by"?: string | null,"end_date"?: string | null,"id"?: string,"organization_id"?: string,"resident_id"?: string,"start_date"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "stays_bed_id_building_id_fkey"
      columns: ["bed_id","building_id"]
isOneToOne: false
      referencedRelation: "bed_directory"
      referencedColumns: ["bed_id","building_id"]
    },{
      foreignKeyName: "stays_bed_id_building_id_fkey"
      columns: ["bed_id","building_id"]
isOneToOne: false
      referencedRelation: "beds"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "stays_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "stays_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "stays_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "stays_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"utility_bill_shares": {
                  Row: {
                    "amount": number,"assignment_id": string | null,"bill_id": string,"days": number,"resident_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"assignment_id"?: string | null,"bill_id": string,"days": number,"resident_id": string
                  }
                  Update: {
                    "amount"?: number,"assignment_id"?: string | null,"bill_id"?: string,"days"?: number,"resident_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "utility_bill_shares_bill_id_fkey"
      columns: ["bill_id"]
isOneToOne: false
      referencedRelation: "utility_bills"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "utility_bill_shares_resident_id_fkey"
      columns: ["resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["resident_id"]
    },{
      foreignKeyName: "utility_bill_shares_resident_id_fkey"
      columns: ["resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["id"]
    }
                  ]
                },"utility_bills": {
                  Row: {
                    "building_id": string,"created_at": string,"created_by": string | null,"due_on": string,"id": string,"kind": string,"label": string,"note": string | null,"organization_id": string,"period_end": string,"period_start": string,"residents_count": number,"room_id": string | null,"split_mode": string,"total_amount": number,"void_reason": string | null,"voided_at": string | null,"voided_by": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "building_id": string,"created_at"?: string,"created_by"?: string | null,"due_on": string,"id"?: string,"kind": string,"label": string,"note"?: string | null,"organization_id": string,"period_end": string,"period_start": string,"residents_count": number,"room_id"?: string | null,"split_mode": string,"total_amount": number,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Update: {
                    "building_id"?: string,"created_at"?: string,"created_by"?: string | null,"due_on"?: string,"id"?: string,"kind"?: string,"label"?: string,"note"?: string | null,"organization_id"?: string,"period_end"?: string,"period_start"?: string,"residents_count"?: number,"room_id"?: string | null,"split_mode"?: string,"total_amount"?: number,"void_reason"?: string | null,"voided_at"?: string | null,"voided_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "utility_bills_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "utility_bills_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    },{
      foreignKeyName: "utility_bills_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "utility_bills_room_id_building_id_fkey"
      columns: ["room_id","building_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id","building_id"]
    }
                  ]
                }
          }
          Views: {
            "bed_directory": {
                  Row: {
                    "bed_id": string,"bed_label": string,"bed_status": string,"building_id": string,"floor_id": string,"floor_label": string,"floor_order": number,"occupied_since": string | null,"organization_id": string,"resident_id": string | null,"resident_name": string | null,"room_id": string,"room_label": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "beds_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "beds_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"building_occupancy": {
                  Row: {
                    "building_id": string,"occupied_beds": number | null,"organization_id": string,"usable_beds": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "beds_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "beds_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"building_stats": {
                  Row: {
                    "beds": number | null,"building_id": string,"floors": number | null,"organization_id": string,"rooms": number | null,"usable_beds": number | null
                  }
                  ComputedFields: never
                  Insert: {
                           "beds"?: never,"building_id"?: string | null,"floors"?: never,"organization_id"?: string | null,"rooms"?: never,"usable_beds"?: never
                         }
                        Update: {
                           "beds"?: never,"building_id"?: string | null,"floors"?: never,"organization_id"?: string | null,"rooms"?: never,"usable_beds"?: never
                         }
                        Relationships: [
                    {
      foreignKeyName: "buildings_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"due_balances": {
                  Row: {
                    "adjustment": number | null,"amount": number,"assignment_id": string | null,"building_id": string,"due_date": string,"due_id": string,"label": string,"organization_id": string,"outstanding": number | null,"paid": number | null,"period_end": string | null,"period_start": string,"resident_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "fee_dues_assignment_id_building_id_fkey"
      columns: ["assignment_id","building_id"]
isOneToOne: false
      referencedRelation: "resident_fee_assignments"
      referencedColumns: ["id","building_id"]
    },{
      foreignKeyName: "fee_dues_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "resident_balances"
      referencedColumns: ["organization_id","resident_id"]
    },{
      foreignKeyName: "fee_dues_resident_fkey"
      columns: ["organization_id","resident_id"]
isOneToOne: false
      referencedRelation: "residents"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"resident_balances": {
                  Row: {
                    "building_id": string,"credit": number | null,"deposit_balance": number | null,"organization_id": string,"outstanding": number | null,"resident_id": string
                  }
                  ComputedFields: never
                  Relationships: [
                    {
      foreignKeyName: "residents_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "building_stats"
      referencedColumns: ["organization_id","building_id"]
    },{
      foreignKeyName: "residents_organization_id_building_id_fkey"
      columns: ["organization_id","building_id"]
isOneToOne: false
      referencedRelation: "buildings"
      referencedColumns: ["organization_id","id"]
    }
                  ]
                },"spending_entries": {
                  Row: {
                    "amount": number | null,"building_id": string | null,"category": string | null,"counterparty": string | null,"id": string | null,"label": string | null,"method": string | null,"organization_id": string | null,"source": string | null,"spent_on": string | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"staff_summary": {
                  Row: {
                    "advance_balance": number | null,"current_salary": number | null,"full_name": string,"job_title": string,"joining_date": string,"leaving_date": string | null,"organization_id": string,"phone": string | null,"profile_id": string | null,"staff_id": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                           "advance_balance"?: never,"current_salary"?: never,"full_name"?: string | null,"job_title"?: string | null,"joining_date"?: string | null,"leaving_date"?: string | null,"organization_id"?: string | null,"phone"?: string | null,"profile_id"?: string | null,"staff_id"?: string | null,"status"?: string | null
                         }
                        Update: {
                           "advance_balance"?: never,"current_salary"?: never,"full_name"?: string | null,"job_title"?: string | null,"joining_date"?: string | null,"leaving_date"?: string | null,"organization_id"?: string | null,"phone"?: string | null,"profile_id"?: string | null,"staff_id"?: string | null,"status"?: string | null
                         }
                        Relationships: [
                    {
      foreignKeyName: "staff_organization_id_fkey"
      columns: ["organization_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_profile_id_fkey"
      columns: ["profile_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Functions: {
            "_apply_credit":
{ Args: { "p_resident": string }; Returns: undefined
                           },
"_bed_name":
{ Args: { "p_bed": string }; Returns: string
                           },
"_bed_occupied_until":
{ Args: { "p_bed": string,"p_ignore_resident"?: string }; Returns: string
                           },
"_bed_promised_before":
{ Args: { "p_leaves": string,"p_resident": string }; Returns: {
              "bed_id": string,
"building_id": string,
"cancel_reason": string | null,
"created_at": string,
"created_by": string | null,
"enquiry_id": string | null,
"from_date": string,
"hold_until": string,
"id": string,
"kind": string,
"move_plan": Json | null,
"note": string | null,
"organization_id": string,
"person_name": string,
"phone": string | null,
"resident_id": string | null,
"resolved_at": string | null,
"status": string,
"to_date": string | null,
"token_amount": number,
"token_method": string | null,
"token_received_on": string | null,
"token_state": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "bed_reservations"
        isOneToOne: true
        isSetofReturn: false
      } },
"_billing_rule":
{ Args: { "p_building": string,"p_org": string }; Returns: {
              "auto_extend_days": number | null,
"building_id": string | null,
"checkout_rule": string,
"created_at": string,
"cycle_every": number,
"cycle_unit": string,
"due_basis": string,
"due_day_of_month": number | null,
"due_month_shift": number,
"due_offset_days": number,
"first_period": string,
"id": string,
"initial_terms": number,
"notes": string | null,
"organization_id": string,
"period_anchor": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "billing_rules"
        isOneToOne: true
        isSetofReturn: false
      } },
"_building_ids":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"_building_payment_accounts":
{ Args: { "p_building": string,"p_org": string }; Returns: {
              "account_number": string | null,
"archived_at": string | null,
"bank_name": string | null,
"building_id": string | null,
"created_at": string,
"created_by": string | null,
"enabled": boolean,
"holder_name": string | null,
"id": string,
"ifsc": string | null,
"instructions": string | null,
"kind": string,
"label": string,
"organization_id": string,
"phone": string | null,
"proof_rule": string,
"qr_version": string | null,
"questions": NonNullable<Json>,
"sort_order": number,
"updated_at": string,
"upi_id": string | null
            }[]
                          SetofOptions: {
        from: "*"
        to: "payment_accounts"
        isOneToOne: false
        isSetofReturn: true
      } },
"_change_fee":
{ Args: { "p_assignment": string,"p_building": string,"p_change": Json,"p_on": string,"p_timing": string }; Returns: Json
                           },
"_change_fees":
{ Args: { "p_building": string,"p_changes": Json,"p_on": string,"p_resident": string,"p_timing": string }; Returns: Json
                           },
"_change_rent":
{ Args: { "p_amount": number,"p_assignment": string,"p_from": string }; Returns: string
                           },
"_check_bed_for_reservation":
{ Args: { "p_bed": string,"p_building": string,"p_from": string,"p_ignore"?: string,"p_to": string }; Returns: undefined
                           },
"_check_payment_answers":
{ Args: { "p_answers": Json,"p_enforce": boolean,"p_questions": Json }; Returns: Json
                           },
"_clean_payment_questions":
{ Args: { "p": Json }; Returns: Json
                           },
"_complaint_for_update":
{ Args: { "p_id": string }; Returns: {
              "area_id": string | null,
"assigned_staff_id": string | null,
"building_id": string,
"category": string,
"closed_at": string | null,
"complaint_no": string,
"cost": number | null,
"created_at": string,
"description": string | null,
"id": string,
"organization_id": string,
"priority": string,
"raised_by": string | null,
"raised_via": string,
"resident_id": string | null,
"resolved_at": string | null,
"room_id": string | null,
"status": string,
"title": string,
"updated_at": string
            }
                          SetofOptions: {
        from: "*"
        to: "complaints"
        isOneToOne: true
        isSetofReturn: false
      } },
"_do_move":
{ Args: { "p_bed": string,"p_building": string,"p_changes": Json,"p_note": string,"p_on": string,"p_resident": string,"p_timing": string }; Returns: Json
                           },
"_due_outstanding":
{ Args: { "p_due": string }; Returns: number
                           },
"_enquiry_access":
{ Args: { "p_building": string,"p_org": string }; Returns: undefined
                           },
"_expire_reservations":
{ Args: { "p_org": string }; Returns: number
                           },
"_generate_dues":
{ Args: { "p_assignment": string,"p_skip"?: number,"p_terms": number }; Returns: number
                           },
"_insert_layout":
{ Args: { "p_building": string,"p_layout": Json,"p_org": string }; Returns: undefined
                           },
"_insert_rooms":
{ Args: { "p_building": string,"p_floor": string,"p_org": string,"p_rooms": Json }; Returns: undefined
                           },
"_is_platform_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"_leave_bed":
{ Args: { "p_on": string,"p_resident": string }; Returns: string
                           },
"_legacy_months":
{ Args: { "p_every": number,"p_unit": string }; Returns: number
                           },
"_mess_days":
{ Args: { "p_building": string,"p_days": number,"p_from": string,"p_org": string }; Returns: Json
                           },
"_mess_guard":
{ Args: { "p_building": string,"p_org": string }; Returns: undefined
                           },
"_mess_today":
{ Args: { "p_org": string }; Returns: string
                           },
"_moved_balances":
{ Args: Record<PropertyKey, never>; Returns: {
              "credit": number,"deposit_balance": number,"outstanding": number,"resident_id": string
            }[]
                           },
"_moved_due_paid":
{ Args: Record<PropertyKey, never>; Returns: {
              "due_id": string,"paid": number
            }[]
                           },
"_my_resident_login":
{ Args: Record<PropertyKey, never>; Returns: {
              "building_id": string,
"created_at": string,
"created_by": string | null,
"organization_id": string,
"profile_id": string,
"resident_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "resident_logins"
        isOneToOne: true
        isSetofReturn: false
      } },
"_next_move_date":
{ Args: { "p_resident": string }; Returns: string
                           },
"_notify_import":
{ Args: { "p_building": string,"p_count": number,"p_org": string }; Returns: undefined
                           },
"_notify_members":
{ Args: { "p_body": string,"p_building": string,"p_dedupe": string,"p_exclude": string,"p_kind": string,"p_link": string,"p_org": string,"p_perm": string,"p_title": string }; Returns: undefined
                           },
"_one_time_fee":
{ Args: { "p_amount": number,"p_building": string,"p_label": string,"p_offset"?: number,"p_org": string,"p_resident": string,"p_start": string }; Returns: string
                           },
"_org_today":
{ Args: { "p_org": string }; Returns: string
                           },
"_owner_orgs":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"_payment_method_changed":
{ Args: { "a": Omit<Database["public"]['Tables']["payment_accounts"]['Row'], Database["public"]['Tables']["payment_accounts"]['ComputedFields']>,"p_what": string }; Returns: undefined
                           },
"_payment_methods_guard":
{ Args: { "p_building": string,"p_org": string }; Returns: undefined
                           },
"_perm_orgs":
{ Args: { "perm": string }; Returns: string[]
                           },
"_portal_pay_enabled":
{ Args: { "p_org": string }; Returns: boolean
                           },
"_portal_stay_enabled":
{ Args: { "p_org": string }; Returns: boolean
                           },
"_receipt_upi":
{ Args: { "p_building": string,"p_org": string }; Returns: string
                           },
"_resolve_terms":
{ Args: { "p_building": string,"p_options": Json,"p_org": string,"p_plan": string }; Returns: Json
                           },
"_run_move":
{ Args: { "p_id": string }; Returns: undefined
                           },
"_staff_advance_balance":
{ Args: { "p_staff": string }; Returns: number
                           },
"_staff_ids":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"_submission_for_review":
{ Args: { "p_id": string }; Returns: {
              "account_id": string,
"account_info": NonNullable<Json>,
"amount": number,
"answers": NonNullable<Json>,
"building_id": string,
"created_at": string,
"id": string,
"method": string,
"note": string | null,
"organization_id": string,
"paid_on": string,
"payment_id": string | null,
"proof_id": string | null,
"purpose": string,
"reject_reason": string | null,
"resident_id": string,
"reviewed_at": string | null,
"reviewed_by": string | null,
"status": string,
"submitted_by": string,
"utr": string
            }
                          SetofOptions: {
        from: "*"
        to: "payment_submissions"
        isOneToOne: true
        isSetofReturn: false
      } },
"_term_row":
{ Args: { "p_amount": number,"p_anchor": string,"p_basis": string,"p_due_day": number,"p_every": number,"p_first": string,"p_k": number,"p_offset": number,"p_shift": number,"p_start": string,"p_unit": string }; Returns: {
              "amt": number,"due": string,"part": boolean,"pe": string,"ps": string,"skip": boolean
            }[]
                           },
"_utility_check":
{ Args: { "p_building": string,"p_end": string,"p_mode": string,"p_room": string,"p_start": string,"p_total": number }; Returns: string
                           },
"_utility_split":
{ Args: { "p_building": string,"p_end": string,"p_mode": string,"p_room": string,"p_start": string,"p_total": number }; Returns: {
              "days": number,"resident_id": string,"share": number
            }[]
                           },
"_utr":
{ Args: { "p": string }; Returns: string
                           },
"add_adjustment":
{ Args: { "p_amount": number,"p_due": string,"p_kind": string,"p_reason": string }; Returns: undefined
                           },
"add_complaint_comment":
{ Args: { "p_complaint": string,"p_note": string }; Returns: undefined
                           },
"add_layout_to_building":
{ Args: { "p_building": string,"p_layout": Json }; Returns: undefined
                           },
"add_resident_full":
{ Args: { "p_bed"?: string,"p_building": string,"p_deposit"?: Json,"p_enquiry"?: string,"p_fee"?: Json,"p_payment"?: Json,"p_reservation"?: string,"p_resident": Json }; Returns: string
                           },
"add_rooms_to_floor":
{ Args: { "p_floor": string,"p_rooms": Json }; Returns: undefined
                           },
"add_staff_pay_rate":
{ Args: { "p_effective_from": string,"p_monthly_salary": number,"p_note"?: string,"p_staff": string }; Returns: undefined
                           },
"apply_due_moves":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"approve_payment_submission":
{ Args: { "p_id": string }; Returns: Json
                           },
"archive_building":
{ Args: { "p_building": string }; Returns: undefined
                           },
"assign_complaint":
{ Args: { "p_complaint": string,"p_staff": string }; Returns: undefined
                           },
"assign_fee":
{ Args: { "p_amount": number,"p_due_offset_days"?: number,"p_label": string,"p_period_months": number,"p_plan": string,"p_resident": string,"p_start": string,"p_terms": number }; Returns: string
                           },
"audit_security":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"bed_availability":
{ Args: { "p_building": string,"p_from": string,"p_ignore_reservation"?: string,"p_ignore_resident"?: string,"p_to"?: string }; Returns: {
              "bed_id": string,"bed_label": string,"busy_until": string,"floor_label": string,"floor_order": number,"next_reserved": string,"room_label": string
            }[]
                           },
"can_access_building":
{ Args: { "bid": string }; Returns: boolean
                           },
"can_access_staff":
{ Args: { "p_staff": string }; Returns: boolean
                           },
"can_edit_mess":
{ Args: { "p_building": string,"p_org": string }; Returns: boolean
                           },
"cancel_notice":
{ Args: { "p_resident": string }; Returns: undefined
                           },
"cancel_reservation":
{ Args: { "p_id": string,"p_reason": string,"p_token_action"?: string }; Returns: undefined
                           },
"change_payment_account":
{ Args: { "p_do": string,"p_id": string }; Returns: undefined
                           },
"change_reservation":
{ Args: { "p_bed": string,"p_from": string,"p_hold_until": string,"p_id": string,"p_name": string,"p_note": string,"p_phone": string,"p_to": string }; Returns: undefined
                           },
"change_resident_fee":
{ Args: { "p_assignment": string,"p_change": Json,"p_dry"?: boolean,"p_note"?: string,"p_on"?: string,"p_timing"?: string }; Returns: Json
                           },
"check_in":
{ Args: { "p_bed": string,"p_resident": string,"p_start": string }; Returns: string
                           },
"check_out":
{ Args: { "p_date": string,"p_reason": string,"p_resident": string,"p_waive_remaining": boolean }; Returns: undefined
                           },
"correct_fee_cycle":
{ Args: { "p_assignment": string,"p_every": number,"p_unit": string }; Returns: undefined
                           },
"create_building_with_layout":
{ Args: { "p_address": string,"p_code": string,"p_layout": Json,"p_name": string,"p_org": string }; Returns: string
                           },
"create_complaint":
{ Args: { "p_area"?: string,"p_building": string,"p_category": string,"p_description": string,"p_priority": string,"p_resident"?: string,"p_room"?: string,"p_title": string }; Returns: string
                           },
"create_custom_role":
{ Args: { "p_keys": (string)[],"p_name": string,"p_org": string }; Returns: string
                           },
"create_enquiry":
{ Args: { "p_budget": number,"p_building": string,"p_expected_join_on": string,"p_follow_up_on": string,"p_name": string,"p_notes": string,"p_org": string,"p_phone": string,"p_source": string }; Returns: string
                           },
"create_fee_assignment":
{ Args: { "p_amount": number,"p_label": string,"p_options"?: Json,"p_plan": string,"p_resident": string,"p_start": string,"p_terms": number }; Returns: string
                           },
"create_monthly_recurring_expenses":
{ Args: { "p_month": string,"p_org": string }; Returns: number
                           },
"create_reservation":
{ Args: { "p_bed": string,"p_building": string,"p_enquiry"?: string,"p_from": string,"p_hold_days"?: number,"p_name": string,"p_note"?: string,"p_phone": string,"p_to"?: string,"p_token"?: number,"p_token_method"?: string,"p_token_on"?: string }; Returns: string
                           },
"create_staff":
{ Args: { "p_building_ids": (string)[],"p_full_name": string,"p_job_title": string,"p_joining_date": string,"p_monthly_salary": number,"p_notes"?: string,"p_org": string,"p_phone": string,"p_profile_id"?: string }; Returns: string
                           },
"dashboard_analytics":
{ Args: { "p_building": string,"p_from": string,"p_org": string,"p_to": string,"p_today": string }; Returns: Json
                           },
"dashboard_summary":
{ Args: { "p_building": string,"p_from": string,"p_org": string,"p_to": string,"p_today": string }; Returns: Json
                           },
"decline_renewal":
{ Args: { "p_id": string,"p_note"?: string }; Returns: undefined
                           },
"delete_custom_role":
{ Args: { "p_role": string }; Returns: undefined
                           },
"delete_enquiry":
{ Args: { "p_enquiry": string }; Returns: undefined
                           },
"delete_mess_slot":
{ Args: { "p_slot": string }; Returns: undefined
                           },
"delete_resident":
{ Args: { "p_resident": string }; Returns: undefined
                           },
"effective_billing_rule":
{ Args: { "p_building": string,"p_org": string }; Returns: Json
                           },
"enquiry_summary":
{ Args: { "p_org": string }; Returns: Json
                           },
"extend_fee_dues":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"fees_overview":
{ Args: { "p_month_start": string,"p_org": string,"p_today": string }; Returns: Json
                           },
"generate_exit_reminders":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"generate_overdue_notifications":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"generate_stay_end_reminders":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"give_notice":
{ Args: { "p_leave_on": string,"p_note"?: string,"p_resident": string }; Returns: undefined
                           },
"has_permission":
{ Args: { "org": string,"perm": string }; Returns: boolean
                           },
"import_residents":
{ Args: { "p_building": string,"p_key": string,"p_rows": Json }; Returns: number
                           },
"is_org_owner":
{ Args: { "org": string }; Returns: boolean
                           },
"is_platform_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"link_enquiry_resident":
{ Args: { "p_enquiry": string,"p_resident": string }; Returns: undefined
                           },
"login_locked_until":
{ Args: { "p_login": string }; Returns: string
                           },
"login_record_failure":
{ Args: { "p_login": string,"p_max"?: number,"p_minutes"?: number }; Returns: string
                           },
"login_record_success":
{ Args: { "p_login": string }; Returns: undefined
                           },
"mark_notifications_read":
{ Args: { "p_ids"?: (string)[],"p_org"?: string }; Returns: number
                           },
"mess_days":
{ Args: { "p_building": string,"p_days"?: number,"p_from"?: string,"p_org": string }; Returns: Json
                           },
"move_now":
{ Args: { "p_id": string }; Returns: undefined
                           },
"move_resident":
{ Args: { "p_bed"?: string,"p_building": string,"p_changes"?: Json,"p_dry"?: boolean,"p_note"?: string,"p_on"?: string,"p_resident": string,"p_timing"?: string }; Returns: Json
                           },
"moved_resident_names":
{ Args: { "p_org": string }; Returns: {
              "code": string,"full_name": string,"id": string
            }[]
                           },
"my_branding":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_mess":
{ Args: { "p_days"?: number }; Returns: Json
                           },
"my_org_context":
{ Args: { "p_slug": string }; Returns: Json
                           },
"my_org_ids":
{ Args: Record<PropertyKey, never>; Returns: string[]
                           },
"my_payment_proof":
{ Args: { "p_id": string }; Returns: string
                           },
"my_payments_page":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_permissions":
{ Args: { "p_org": string }; Returns: (string)[]
                           },
"my_portal":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_stay":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"nav_signals":
{ Args: { "p_slug": string }; Returns: Json
                           },
"next_sequence":
{ Args: { "p_key": string,"p_org": string }; Returns: number
                           },
"pay_month_salaries":
{ Args: { "p_items": Json,"p_method": string,"p_month": string,"p_org": string,"p_paid_on": string }; Returns: number
                           },
"pay_salary":
{ Args: { "p_advance_recovered": number,"p_deductions": number,"p_gross": number,"p_method": string,"p_month": string,"p_note": string,"p_paid_on": string,"p_reference": string,"p_staff": string }; Returns: string
                           },
"payment_qr_version":
{ Args: { "p_account": string }; Returns: string
                           },
"payment_submissions_page":
{ Args: { "p_building"?: string,"p_limit"?: number,"p_offset"?: number,"p_org": string,"p_resident"?: string,"p_status": string }; Returns: Json
                           },
"preview_billing":
{ Args: { "p_amount": number,"p_building": string,"p_options"?: Json,"p_org": string,"p_plan"?: string,"p_start": string,"p_terms"?: number }; Returns: {
              "amount": number,"due_date": string,"part": boolean,"period_end": string,"period_start": string,"term_no": number
            }[]
                           },
"process_reservations":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"profit_by_building":
{ Args: { "p_from": string,"p_org": string,"p_to": string }; Returns: {
              "building_id": string,"building_name": string,"collected": number,"net": number,"spent": number
            }[]
                           },
"prune_housekeeping":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"receipt_upi":
{ Args: { "p_building": string }; Returns: string
                           },
"record_deposit":
{ Args: { "p_amount": number,"p_date": string,"p_kind": string,"p_method": string,"p_note": string,"p_reference": string,"p_resident": string }; Returns: undefined
                           },
"record_expense":
{ Args: { "p_amount": number,"p_building": string,"p_category": string,"p_date": string,"p_method": string,"p_note": string,"p_org": string,"p_reference": string,"p_title": string,"p_vendor": string }; Returns: string
                           },
"record_payment":
{ Args: { "p_amount": number,"p_due_ids"?: (string)[],"p_idempotency": string,"p_method": string,"p_note": string,"p_paid_on": string,"p_reference": string,"p_resident": string }; Returns: string
                           },
"record_staff_advance":
{ Args: { "p_amount": number,"p_date": string,"p_kind": string,"p_method": string,"p_note": string,"p_reference": string,"p_staff": string }; Returns: undefined
                           },
"reject_payment_submission":
{ Args: { "p_id": string,"p_reason": string }; Returns: undefined
                           },
"remove_building_mess_menu":
{ Args: { "p_building": string }; Returns: undefined
                           },
"remove_mess_change":
{ Args: { "p_change": string }; Returns: undefined
                           },
"renew_assignment":
{ Args: { "p_assignment": string,"p_terms": number }; Returns: undefined
                           },
"renew_stay":
{ Args: { "p_assignment"?: string,"p_extend_dues"?: boolean,"p_move_on"?: string,"p_new_bed"?: string,"p_note"?: string,"p_rent"?: number,"p_rent_from"?: string,"p_resident": string,"p_until"?: string }; Returns: Json
                           },
"request_my_renewal":
{ Args: { "p_note": string,"p_preferred_bed": string,"p_same_bed": boolean,"p_until": string }; Returns: string
                           },
"resident_can_read_document":
{ Args: { "p_attachment": string }; Returns: boolean
                           },
"resident_raise_complaint":
{ Args: { "p_category": string,"p_description": string,"p_title": string }; Returns: string
                           },
"resident_receipt":
{ Args: { "p_receipt_no": string }; Returns: Json
                           },
"resident_request_bed_change":
{ Args: { "p_preferred_room": string,"p_reason": string }; Returns: string
                           },
"resident_type_counts":
{ Args: { "p_building"?: string,"p_org": string }; Returns: {
              "n": number,"resident_type_id": string
            }[]
                           },
"resident_update_my_profile":
{ Args: { "p_fields": Json }; Returns: undefined
                           },
"resolve_reservation_token":
{ Args: { "p_action": string,"p_id": string }; Returns: undefined
                           },
"reverse_payment":
{ Args: { "p_payment": string,"p_reason": string }; Returns: undefined
                           },
"reverse_salary":
{ Args: { "p_reason": string,"p_salary": string }; Returns: undefined
                           },
"revoke_user_sessions":
{ Args: { "p_user": string }; Returns: undefined
                           },
"save_mess_change":
{ Args: { "p_building": string,"p_closed": boolean,"p_date": string,"p_ends": string,"p_items": string,"p_note": string,"p_slot": string,"p_starts": string }; Returns: string
                           },
"save_mess_day":
{ Args: { "p_entries": Json,"p_menu": string,"p_weekdays": (number)[] }; Returns: undefined
                           },
"save_mess_slot":
{ Args: { "p_ends": string,"p_menu": string,"p_name": string,"p_slot": string,"p_starts": string }; Returns: string
                           },
"save_payment_account":
{ Args: { "p": Json,"p_building": string,"p_id": string,"p_org": string }; Returns: string
                           },
"search_residents":
{ Args: { "p_building"?: string,"p_limit"?: number,"p_offset"?: number,"p_org": string,"p_query"?: string,"p_status"?: string,"p_today"?: string }; Returns: {
              "bed_label": string,"building_id": string,"code": string,"full_name": string,"id": string,"join_date": string,"left_on": string,"overdue": number,"phone": string,"photo_updated_at": string,"resident_type_id": string,"room_label": string,"status": string,"total_count": number,"upcoming": number
            }[]
                           },
"seed_default_catalog":
{ Args: { "p_org": string }; Returns: undefined
                           },
"seed_expense_categories":
{ Args: { "p_org": string }; Returns: undefined
                           },
"seed_resident_portal_permissions":
{ Args: { "p_org": string }; Returns: undefined
                           },
"seed_resident_types":
{ Args: { "p_org": string }; Returns: undefined
                           },
"set_building_shared_methods":
{ Args: { "p_building": string,"p_on": boolean }; Returns: undefined
                           },
"set_complaint_cost":
{ Args: { "p_amount": number,"p_complaint": string,"p_note"?: string }; Returns: undefined
                           },
"set_complaint_status":
{ Args: { "p_complaint": string,"p_note"?: string,"p_status": string }; Returns: undefined
                           },
"set_fee_auto":
{ Args: { "p_assignment": string,"p_on": boolean }; Returns: undefined
                           },
"set_member_buildings":
{ Args: { "p_buildings": (string)[],"p_member": string }; Returns: undefined
                           },
"set_role_permissions":
{ Args: { "p_keys": (string)[],"p_role": string }; Returns: undefined
                           },
"spending_summary":
{ Args: { "p_building": string,"p_from": string,"p_org": string,"p_to": string }; Returns: Json
                           },
"split_utility_bill":
{ Args: { "p_building": string,"p_due_on": string,"p_end": string,"p_kind": string,"p_label": string,"p_mode": string,"p_note"?: string,"p_room": string,"p_start": string,"p_total": number }; Returns: string
                           },
"start_mess_menu":
{ Args: { "p_building"?: string,"p_org": string }; Returns: string
                           },
"submit_my_payment":
{ Args: { "p_account": string,"p_advance_ok": boolean,"p_amount": number,"p_answers"?: Json,"p_id": string,"p_note": string,"p_paid_on": string,"p_proof"?: Json,"p_purpose": string,"p_utr": string }; Returns: string
                           },
"swap_beds":
{ Args: { "p_a": string,"p_b": string,"p_note"?: string,"p_on"?: string }; Returns: undefined
                           },
"transfer_bed":
{ Args: { "p_date": string,"p_new_bed": string,"p_resident": string }; Returns: string
                           },
"update_enquiry":
{ Args: { "p_expected_join_on": string,"p_follow_up_on": string,"p_id": string,"p_lost_reason": string,"p_notes": string,"p_status": string,"p_token_amount": number,"p_visit_on": string }; Returns: undefined
                           },
"update_staff_profile":
{ Args: { "p_building_ids": (string)[],"p_full_name": string,"p_job_title": string,"p_joining_date": string,"p_leaving_date": string,"p_notes"?: string,"p_phone": string,"p_staff": string,"p_status": string }; Returns: undefined
                           },
"utility_split_preview":
{ Args: { "p_building": string,"p_end": string,"p_mode": string,"p_room": string,"p_start": string,"p_total": number }; Returns: {
              "code": string,"days": number,"full_name": string,"resident_id": string,"room_label": string,"share": number
            }[]
                           },
"void_expense":
{ Args: { "p_expense": string,"p_reason": string }; Returns: undefined
                           },
"void_utility_bill":
{ Args: { "p_bill": string,"p_reason": string }; Returns: undefined
                           },
"withdraw_my_payment":
{ Args: { "p_id": string }; Returns: undefined
                           },
"withdraw_my_renewal":
{ Args: Record<PropertyKey, never>; Returns: undefined
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
