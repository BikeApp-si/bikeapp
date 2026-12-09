// A topic page's words (topic.tsx draws them): the product's parts, the solutions, and the pages about Bike itself.
// Every line must be true of Bike as built; something not built yet says so in its own words.

export type Section = {
  label?: string;
  title: string;
  second?: string; // the heading's greyed second phrase
  paras?: string[];
  points?: string[]; // a list
  steps?: [string, string][]; // numbered, a title and its line
  quote?: string; // something an admin types
  cards?: [string, string][]; // a grid of short cards: title, text
  shot?: { src: string; alt: string; address?: string };
};

export type Topic = {
  path: string;
  nav: string; // its name in the menus
  summary: string; // one line, for menus, cards and the page's description
  eyebrow: string;
  title: string;
  second?: string; // the title's second phrase, in the logo's light
  lead: string;
  shot?: { src: string; alt: string; address?: string };
  sections: Section[];
  related: string[]; // paths of the pages it leads to
  docs?: string; // the docs page that says how, by its slug
};
