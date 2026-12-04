// Web: Google Maps Geocoder (loaded by the map on the same screen).
declare const google: any;
export interface AddressParts { house_number?: string; street?: string; city?: string; state?: string; zip_code?: string }

async function geocoder() {
  if (typeof google === 'undefined' || !google.maps?.importLibrary) return null;
  const { Geocoder } = await google.maps.importLibrary('geocoding');
  return new Geocoder();
}

export async function geocodeAddress(address: string): Promise<{ lat: number; lng: number } | null> {
  const g = await geocoder();
  if (!g) return null;
  const { results } = await g.geocode({ address, region: 'us' });
  const loc = results?.[0]?.geometry?.location;
  return loc ? { lat: loc.lat(), lng: loc.lng() } : null;
}

export async function reverseGeocode(lat: number, lng: number): Promise<AddressParts | null> {
  const g = await geocoder();
  if (!g) return null;
  const { results } = await g.geocode({ location: { lat, lng } });
  const comps: any[] = results?.[0]?.address_components ?? [];
  const get = (type: string, short = false) => { const c = comps.find((x) => x.types.includes(type)); return c ? (short ? c.short_name : c.long_name) : ''; };
  return { house_number: get('street_number'), street: get('route'), city: get('locality') || get('sublocality'),
    state: get('administrative_area_level_1', true), zip_code: get('postal_code') };
}
