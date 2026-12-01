import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mapUnitCatalogRows } from './catalog.read-model';

describe('catalog read model', () => {
  it('returns catalog units with holder promotion/team privacy mapping', () => {
    const result = mapUnitCatalogRows(
      [
        {
          id: 'unit-1',
          project_id: 'project-1',
          project_code: 'PRJ-01',
          project_name: 'FIM Residence',
          project_city: 'Bandung',
          developer_id: 'developer-1',
          developer_name: 'FIM Developer',
          property_type_id: 'type-1',
          property_type_code: 'T-36',
          property_type_name: 'Type 36',
          unit_code: 'A-01',
          block_number: 'A',
          land_area: '72',
          building_area: '36',
          catalog_price: '650000000',
          orientation: 'SOUTH',
          is_hook: false,
          status: 'BOOKED',
          current_holder_sales_id: 'sales-1',
          current_holder_sales_name: 'Fariz Aditya',
          current_holder_team_id: 'team-1',
          current_holder_team_name: 'Tim 01',
          current_holder_team_code: 'TIM-01',
          status_updated_at: '2026-11-25T10:00:00.000Z',
        },
      ]
    );

    assert.equal(result[0]?.catalog_price, 650000000);
    assert.equal(result[0]?.currentHolderSalesFirstName, 'Fariz');
    assert.equal(result[0]?.currentHolderTeamCode, 'TIM-01');
    assert.equal(result[0]?.current_holder_sales_id, 'sales-1');
  });
});
