const PATHS = {
  github:
    'M12 2C6.48 2 2 6.48 2 12.02c0 4.42 2.87 8.17 6.84 9.5.5.09.68-.22.68-.48l-.01-1.7c-2.78.6-3.37-1.34-3.37-1.34-.45-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.61.07-.61 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.64-1.34-2.22-.25-4.56-1.11-4.56-4.95 0-1.09.39-1.99 1.03-2.69-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.03A9.56 9.56 0 0 1 12 6.84c.85 0 1.71.12 2.5.34 1.91-1.3 2.75-1.03 2.75-1.03.55 1.38.2 2.4.1 2.65.64.7 1.03 1.6 1.03 2.69 0 3.85-2.34 4.7-4.57 4.94.36.31.68.92.68 1.86l-.01 2.75c0 .27.18.58.69.48A10.02 10.02 0 0 0 22 12.02C22 6.48 17.52 2 12 2Z',
  arrowUpRight: 'M7 17 17 7M8 7h9v9',
  copy: 'M9 9h10.5v10.5H9zM5 15V4.5h10.5',
  check: 'M20 6 9 17l-5-5',
  terminal: 'M4 5h16v14H4zM8 10l2.5 2L8 14M13 14h3',
  archive: 'M4 8h16v11H4zM3 4h18v4H3zM10 12h4',
  upload: 'M12 15V4M7 8.5l5-5 5 5M5 20h14',
  search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.8-4.8',
  download: 'M12 4v11M7 10.5l5 5 5-5M5 20h14',
  file: 'M14 3H6v18h12V7zM14 3v4h4',
  x: 'M18 6 6 18M6 6l12 12',
  shield: 'M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z',
  info: 'M12 11v5.5M12 7.5v.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  chevron: 'm9 6 6 6-6 6',
  bolt: 'M13 3 5 13.5h6L10 21l8-10.5h-6z',
  refresh: 'M20 11a8 8 0 1 0-2.34 5.66M20 4v7h-7',
}

export default function Icon({ name, size = 16, className = '' }) {
  const filled = name === 'github'
  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
