-- PM review demo: 11 Artepharm/APDL LTR products + sample Doctor CRM profiles (Tier A & B).

-- Fixed demo product IDs (idempotent upsert)
INSERT INTO public.products (
  id, brand_name, generic_name, is_ltr_exclusive, is_active,
  target_retail_price, min_wholesale_price, seeding_category,
  regulatory_status, country_of_origin, strength_label,
  feature_1, benefit_1, feature_2, benefit_2, feature_3, benefit_3
) VALUES
  (
    'a1000001-0001-4001-8001-000000000001',
    'Artequick®', 'Artemisinin and Piperaquine Tablets', true, true,
    8.50, 5.20, 'pharmaceuticals',
    'notification_pending', 'China', '62.5mg / 375mg',
    'Fixed-dose ACT', 'Rapid parasite clearance with convenient once-daily dosing for uncomplicated P. falciparum.',
    'WHO prequalified lineage', 'Supports national malaria protocol alignment and pharmacy confidence at point of care.',
    'Heat-stable blister', 'Field teams can detail shelf stability without cold-chain anxiety in equatorial climates.'
  ),
  (
    'a1000001-0001-4001-8001-000000000002',
    'Artekin®', 'Artemether and Lumefantrine Tablets', true, true,
    7.80, 4.90, 'pharmaceuticals',
    'notification_pending', 'China', '20mg / 120mg',
    'Co-formulated ACT', 'Dual mechanism reduces recrudescence risk versus monotherapy artemisinin.',
    'Pediatric-friendly positioning', 'Enables clinic conversations on weight-band dosing and caregiver adherence.',
    'Established prescriber familiarity', 'Leverages decade of SSA malaria treatment experience in detailing.'
  ),
  (
    'a1000001-0001-4001-8001-000000000003',
    'Artecom®', 'Artesunate and Amodiaquine Tablets', true, true,
    6.90, 4.10, 'pharmaceuticals',
    'notification_pending', 'China', '100mg / 270mg',
    'Three-day oral course', 'Completes uncomplicated malaria treatment without injection burden.',
    'Cost-accessible tier', 'Supports public-sector and NGO facility tenders with predictable unit economics.',
    'Artepharm quality narrative', 'Chinese GMP dossier under South Sudan regulatory review pipeline.'
  ),
  (
    'a1000001-0001-4001-8001-000000000004',
    'Artesun®', 'Artesunate for Injection', true, true,
    12.00, 8.50, 'pharmaceuticals',
    'notification_pending', 'China', '60mg vial',
    'IV/IM artesunate', 'First-line severe malaria management when oral therapy is not feasible.',
    'Hospital channel focus', 'Targets emergency departments and referral centres in your A-tier facilities.',
    'Rapid clinical onset', 'Detailing hook: measurable parasite reduction within hours of administration.'
  ),
  (
    'a1000001-0001-4001-8001-000000000005',
    'Artecan®', 'Artemisinin Capsules', true, true,
    5.50, 3.40, 'pharmaceuticals',
    'authorized_for_import', 'China', '100mg',
    'Monotherapy artemisinin', 'Reserve for protocol-defined scenarios under medical officer supervision.',
    'Capsule presentation', 'Alternative for patients who cannot swallow large bi-layer tablets.',
    'Import authorized', 'Regulatory confidence badge for ethics-sensitive detailing conversations.'
  ),
  (
    'a1000001-0001-4001-8001-000000000006',
    'Duo-Cotecxin®', 'Dihydroartemisinin and Piperaquine Tablets', true, true,
    9.20, 5.80, 'pharmaceuticals',
    'notification_pending', 'China', '40mg / 320mg',
    'DHA-PPQ combination', 'Extends post-treatment prophylaxis window versus shorter-acting partners.',
    'Private hospital pull', 'High patient volume facilities value reduced reinfection conversations.',
    'Premium ACT positioning', 'Differentiate on piperaquine exposure duration in competitive sets.'
  ),
  (
    'a1000001-0001-4001-8001-000000000007',
    'Artemisinin API', 'Artemisinin', true, true,
    180.00, 140.00, 'pharmaceuticals',
    'notification_pending', 'China', 'API',
    'Upstream API supply', 'Supports local compounders and ministry technical discussions.',
    'Traceable Artepharm origin', 'Dossier-linked batch documentation for regulatory audits.',
    NULL, NULL
  ),
  (
    'a1000001-0001-4001-8001-000000000008',
    'Piperaquine Phosphate API', 'Piperaquine', true, true,
    95.00, 72.00, 'pharmaceuticals',
    'notification_pending', 'China', 'API',
    'Partner API availability', 'Enables FPP manufacturers to source vetted piperaquine phosphate.',
    'Specification consistency', 'Reduces assay variance complaints in tender submissions.',
    NULL, NULL
  ),
  (
    'a1000001-0001-4001-8001-000000000009',
    'Glucophage®', 'Metformin Hydrochloride Tablets', true, true,
    4.20, 2.80, 'pharmaceuticals',
    'notification_pending', 'India', '500mg',
    'First-line T2DM', 'Aligns with IDF-style step therapy messaging for chronic disease clinics.',
    'APDL India manufacturing', 'Trusted distributor narrative for non-malaria portfolio expansion.',
    'High refill frequency', 'Drives pharmacy reorder cadence and rep call productivity.'
  ),
  (
    'a1000001-0001-4001-8001-000000000010',
    'Amoxil®', 'Amoxicillin Capsules', true, true,
    3.80, 2.40, 'pharmaceuticals',
    'authorized_for_import', 'India', '500mg',
    'Broad-spectrum oral antibiotic', 'Covers common outpatient RTI and UTI presentations.',
    'Import authorized', 'Use regulatory badge when detailing against informal market imports.',
    'Capsule stability', 'Room-temperature supply chain friendly for clinic cupboards.'
  ),
  (
    'a1000001-0001-4001-8001-000000000011',
    'Cipro®', 'Ciprofloxacin Tablets', true, true,
    5.10, 3.30, 'pharmaceuticals',
    'notification_pending', 'India', '500mg',
    'Fluoroquinolone option', 'Reserved infections per local antimicrobial stewardship guidance.',
    'Hospital formulary SKU', 'Pairs with Artepharm malaria portfolio for mixed therapeutic calls.',
    'APDL brand equity', 'Recognizable international brand styling on shelf.'
  )
ON CONFLICT (id) DO UPDATE SET
  brand_name = EXCLUDED.brand_name,
  generic_name = EXCLUDED.generic_name,
  is_ltr_exclusive = EXCLUDED.is_ltr_exclusive,
  is_active = EXCLUDED.is_active,
  target_retail_price = EXCLUDED.target_retail_price,
  min_wholesale_price = EXCLUDED.min_wholesale_price,
  seeding_category = EXCLUDED.seeding_category,
  regulatory_status = EXCLUDED.regulatory_status,
  country_of_origin = EXCLUDED.country_of_origin,
  strength_label = EXCLUDED.strength_label,
  feature_1 = EXCLUDED.feature_1,
  benefit_1 = EXCLUDED.benefit_1,
  feature_2 = EXCLUDED.feature_2,
  benefit_2 = EXCLUDED.benefit_2,
  feature_3 = EXCLUDED.feature_3,
  benefit_3 = EXCLUDED.benefit_3,
  deleted_at = NULL,
  updated_at = now();

-- Sample HCP profiles (auto-classification via volume / potential)
INSERT INTO public.crm_doctors (
  id,
  salutation, first_name, last_name, preferred_name,
  medical_specialty, qualification, license_number,
  tribe, county, city_town,
  workplace_name, workplace_type, department,
  phone_primary, email,
  monthly_patient_volume, potential_score, satisfaction_score,
  last_contact_date, visit_notes
) VALUES
  (
    'd1000001-0001-4001-8001-000000000001',
    'Dr', 'James', 'Kuol', NULL,
    'Internal Medicine', 'MBBS, MMed', 'MOH-SS-IM-00421',
    'Dinka', 'Central Equatoria', 'Juba',
    'Juba Teaching Hospital', 'Teaching Hospital', 'Internal Medicine',
    '+211 920 100 201', 'j.kuol.demo@example.com',
    180, 8.5, 4,
    (CURRENT_DATE - 3), 'High malaria caseload; receptive to ACT detailing. Requested Artequick samples.'
  ),
  (
    'd1000001-0001-4001-8001-000000000002',
    'Dr', 'Mary', 'Achiek', NULL,
    'Paediatrics', 'MBBS, DCH', 'MOH-SS-PD-01088',
    'Bari', 'Central Equatoria', 'Juba',
    'Al Sabah Children Hospital', 'Public Hospital', 'Paediatrics',
    '+211 920 100 202', 'm.achiek.demo@example.com',
    220, 9.0, 5,
    (CURRENT_DATE - 1), 'Tier A paediatric prescriber — prioritise Artekin and paediatric dosing aids.'
  ),
  (
    'd1000001-0001-4001-8001-000000000003',
    'Dr', 'Peter', 'Lok', NULL,
    'General Practice', 'MBBS', 'MOH-SS-GP-02015',
    'Nuer', 'Upper Nile', 'Malakal',
    'Malakal Teaching Hospital', 'Public Hospital', 'Outpatient',
    '+211 920 100 203', NULL,
    75, 6.2, 3,
    (CURRENT_DATE - 12), 'Tier B growth account — building trust; introduce Artecom oral course.'
  ),
  (
    'd1000001-0001-4001-8001-000000000004',
    'Dr', 'Sarah', 'Mai', NULL,
    'Obstetrics & Gynaecology', 'MBBS, MObGyn', 'MOH-SS-OG-00776',
    'Shilluk', 'Upper Nile', 'Malakal',
    'Malakal Teaching Hospital', 'Public Hospital', 'Maternity',
    '+211 920 100 204', 's.mai.demo@example.com',
    95, 6.8, 4,
    (CURRENT_DATE - 7), 'Tier B — chronic disease cross-sell opportunity (metformin) after malaria call.'
  ),
  (
    'd1000001-0001-4001-8001-000000000005',
    'Dr', 'Daniel', 'Yel', NULL,
    'Emergency Medicine', 'MBBS, EM', 'MOH-SS-EM-00302',
    'Dinka', 'Lakes', 'Rumbek',
    'Rumbek State Hospital', 'Public Hospital', 'Emergency',
    '+211 920 100 205', NULL,
    140, 7.5, NULL,
    NULL, 'New A-tier target — schedule first visit; prepare Artesun injection narrative.'
  )
ON CONFLICT (id) DO UPDATE SET
  salutation = EXCLUDED.salutation,
  first_name = EXCLUDED.first_name,
  last_name = EXCLUDED.last_name,
  medical_specialty = EXCLUDED.medical_specialty,
  qualification = EXCLUDED.qualification,
  license_number = EXCLUDED.license_number,
  tribe = EXCLUDED.tribe,
  county = EXCLUDED.county,
  city_town = EXCLUDED.city_town,
  workplace_name = EXCLUDED.workplace_name,
  workplace_type = EXCLUDED.workplace_type,
  department = EXCLUDED.department,
  phone_primary = EXCLUDED.phone_primary,
  email = EXCLUDED.email,
  monthly_patient_volume = EXCLUDED.monthly_patient_volume,
  potential_score = EXCLUDED.potential_score,
  satisfaction_score = EXCLUDED.satisfaction_score,
  last_contact_date = EXCLUDED.last_contact_date,
  visit_notes = EXCLUDED.visit_notes,
  updated_at = now();

-- Re-apply auto classification for seeded metrics
UPDATE public.crm_doctors d
SET auto_classification = public.crm_compute_doctor_auto_classification(
  d.monthly_patient_volume,
  d.potential_score
)
WHERE d.id IN (
  'd1000001-0001-4001-8001-000000000001',
  'd1000001-0001-4001-8001-000000000002',
  'd1000001-0001-4001-8001-000000000003',
  'd1000001-0001-4001-8001-000000000004',
  'd1000001-0001-4001-8001-000000000005'
);
