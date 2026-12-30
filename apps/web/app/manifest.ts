import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'MCI Porto · Agenda e frequência',
    short_name: 'MCI Porto',
    description: 'Agenda, acolhimento, cultos, eventos e relatórios da MCI Porto.',
    id: '/',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait',
    background_color: '#0f2537',
    theme_color: '#0f2537',
    lang: 'pt-PT',
    categories: ['productivity', 'lifestyle'],
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      {
        name: 'Registar culto',
        short_name: 'Culto',
        description: 'Abrir diretamente o registo de culto de domingo',
        url: '/?view=services&create=1',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Aniversários',
        short_name: 'Aniversários',
        description: 'Ver os aniversários e casamentos do mês',
        url: '/?view=birthdays',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
      {
        name: 'Relatório semanal',
        short_name: 'Relatórios',
        description: 'Rever e enviar o formulário semanal à sede',
        url: '/?view=reports',
        icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
      },
    ],
  };
}
