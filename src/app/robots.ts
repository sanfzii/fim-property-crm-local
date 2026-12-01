import type { MetadataRoute } from 'next';

/**
 * CRM ini adalah aplikasi internal. Jangan biarkan mesin pencari mengindeks
 * halaman login maupun route terlindungi.
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      disallow: '/',
    },
  };
}
