import * as Location from 'expo-location';

export interface AddressParts { house_number?: string; street?: string; city?: string; state?: string; zip_code?: string }

export async function geocodeAddress(address: string): Promise<{ lat: number; lng: number } | null> {
  const r = await Location.geocodeAsync(address);
  return r[0] ? { lat: r[0].latitude, lng: r[0].longitude } : null;
}

export async function reverseGeocode(lat: number, lng: number): Promise<AddressParts | null> {
  const [a] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
  return a ? { house_number: a.streetNumber ?? '', street: a.street ?? '', city: a.city ?? '', state: a.region ?? '', zip_code: a.postalCode ?? '' } : null;
}
