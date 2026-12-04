export const INDUSTRIES = ['hvac', 'construction', 'house_cleaning', 'electrical', 'plumbing', 'landscaping', 'painting',
  'roofing', 'maintenance', 'transportation', 'warehouse', 'general_services', 'other'] as const;
export type Industry = typeof INDUSTRIES[number];

export const TIMEZONES = ['America/New_York', 'America/Chicago', 'America/Denver', 'America/Phoenix', 'America/Los_Angeles',
  'America/Anchorage', 'Pacific/Honolulu', 'America/Sao_Paulo', 'Europe/Lisbon'];
export const CURRENCIES = ['USD', 'CAD', 'BRL', 'EUR'];
export const US_STATES = ['AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME','MD','MA',
  'MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY'];
