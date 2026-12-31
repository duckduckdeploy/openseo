export interface Author {
  name: string;
  /** Square photo under public/. */
  photo: string;
  /** Public profiles: shown in the author box, and `sameAs` in structured data. */
  profiles: { label: string; url: string }[];
}

export const osamaKhan: Author = {
  name: 'Osama Khan',
  photo: '/images/authors/osama-khan.webp',
  profiles: [
    { label: 'X', url: 'https://x.com/osamakhanmkt' },
    { label: 'LinkedIn', url: 'https://www.linkedin.com/in/muhammad-osama-khan/' },
    { label: 'Medium', url: 'https://medium.com/@osamaseoz' },
  ],
};
