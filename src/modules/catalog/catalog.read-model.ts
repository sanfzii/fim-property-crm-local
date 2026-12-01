import type { UnitStatus } from '@/types/database.types';

export interface UnitHolderPrivacyInfo {
  currentHolderSalesFirstName: string | null;
  currentHolderTeamCode: string | null;
  currentHolderDisplayLabel: string | null;
}

export interface UnitCatalogDto {
  id: string;
  project_id: string;
  project_code: string;
  project_name: string;
  project_city: string;
  developer_id: string;
  developer_name: string;
  property_type_id: string;
  property_type_code: string;
  property_type_name: string;
  unit_code: string;
  block_number: string;
  land_area: number;
  building_area: number;
  catalog_price: number;
  orientation: string | null;
  is_hook: boolean;
  status: UnitStatus;
  current_holder_sales_id: string | null;
  current_holder_team_id: string | null;
  current_holder_team_name: string | null;
  currentHolderSalesFirstName: string | null;
  currentHolderTeamCode: string | null;
  currentHolderDisplayLabel: string | null;
  status_updated_at: string;
}

export interface RawUnitCatalogViewRow extends Omit<UnitCatalogDto, 'land_area' | 'building_area' | 'catalog_price' | 'currentHolderSalesFirstName' | 'currentHolderTeamCode' | 'currentHolderDisplayLabel'> {
  land_area: number | string;
  building_area: number | string;
  catalog_price: number | string;
  current_holder_sales_name: string | null;
  current_holder_team_code: string | null;
}

export function formatUnitHolderPrivacy(params: {
  status: UnitStatus;
  holderFullName?: string | null;
  holderTeamCode?: string | null;
}): UnitHolderPrivacyInfo {
  if (params.status === 'AVAILABLE') {
    return {
      currentHolderSalesFirstName: null,
      currentHolderTeamCode: null,
      currentHolderDisplayLabel: null,
    };
  }

  const trimmedName = (params.holderFullName ?? '').trim();
  const firstName = trimmedName.length > 0 ? (trimmedName.split(/\s+/)[0] ?? null) : null;
  const normalizedTeamCode = (params.holderTeamCode ?? '').trim().toUpperCase() || null;
  const displayLabel = firstName && normalizedTeamCode
    ? `${firstName} • ${normalizedTeamCode}`
    : firstName ?? normalizedTeamCode;

  return {
    currentHolderSalesFirstName: firstName,
    currentHolderTeamCode: normalizedTeamCode,
    currentHolderDisplayLabel: displayLabel,
  };
}

export function mapUnitCatalogRows(rawRows: RawUnitCatalogViewRow[]): UnitCatalogDto[] {
  return rawRows.map((row) => {
    const holderPrivacy = formatUnitHolderPrivacy({
      status: row.status,
      holderFullName: row.current_holder_sales_name,
      holderTeamCode: row.current_holder_team_code,
    });
    const isAvailable = row.status === 'AVAILABLE';

    return {
      id: row.id,
      project_id: row.project_id,
      project_code: row.project_code,
      project_name: row.project_name,
      project_city: row.project_city,
      developer_id: row.developer_id,
      developer_name: row.developer_name,
      property_type_id: row.property_type_id,
      property_type_code: row.property_type_code,
      property_type_name: row.property_type_name,
      unit_code: row.unit_code,
      block_number: row.block_number,
      land_area: Number(row.land_area),
      building_area: Number(row.building_area),
      catalog_price: Number(row.catalog_price),
      orientation: row.orientation,
      is_hook: row.is_hook,
      status: row.status,
      current_holder_sales_id: isAvailable ? null : row.current_holder_sales_id,
      current_holder_team_id: isAvailable ? null : row.current_holder_team_id,
      current_holder_team_name: isAvailable ? null : row.current_holder_team_name,
      currentHolderSalesFirstName: holderPrivacy.currentHolderSalesFirstName,
      currentHolderTeamCode: holderPrivacy.currentHolderTeamCode,
      currentHolderDisplayLabel: holderPrivacy.currentHolderDisplayLabel,
      status_updated_at: row.status_updated_at,
    };
  });
}
