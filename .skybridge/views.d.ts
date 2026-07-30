export {};

declare module "skybridge/server" {
  interface ViewNameRegistry {
    "browse-movies-list": true;
    "movie-collection-list": true;
    "movie-detail": true;
    "movie-list": true;
    "shortlist-list": true;
    "similar-movie-list": true;
    "watch-providers": true;
  }
}
