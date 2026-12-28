/**
 * English text for search engines, link previews and browsers without JavaScript.
 * The build writes it into the page. The game never loads it.
 */
import { LANGUAGE } from "./language.ts";

export const PAGE = {
  title: LANGUAGE.title,
  description: "Build your own harbour town on an island. Hafenkrone is a peaceful, free city builder for computers and iPad. It runs in your browser, needs no account and also works offline.",
  shareTitle: "Hafenkrone: Build your own harbour town",
  shareText: "A peaceful island city builder. Free in your browser, no account needed.",
  picture: "A harbour town with red roofs on an island. A trading ship is moored at the quay.",
  about: [
    "Hafenkrone is a peaceful city builder set on an island. You lay roads, build houses and workshops, look after your residents and trade with the ship that calls at your harbour.",
    "The game is free and needs no account. It runs in your browser, on computers and on iPad. Once it has loaded, you can also play without an internet connection.",
    "Hafenkrone needs JavaScript. Turn it on in your browser settings and reload the page.",
  ],
  link: "Hafenkrone in English",
};
