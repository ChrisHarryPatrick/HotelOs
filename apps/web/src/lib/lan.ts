// The configured addresses say "localhost", which is only right on the computer running HotelOS. A phone on the hotel
// wifi opens the site by that computer's network address, so "localhost" is swapped for whatever address was used.
export function forThisHost(url: string, pageHost: string | undefined = typeof window === 'undefined' ? undefined : window.location.hostname): string {
  if (!pageHost || pageHost === 'localhost' || pageHost === '127.0.0.1') return url;
  return url.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1)(?=[:/]|$)/, `$1${pageHost}`);
}
