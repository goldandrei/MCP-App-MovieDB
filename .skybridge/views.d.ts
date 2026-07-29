export {};

declare module "skybridge/server" {
  interface ViewNameRegistry {
    "movie-detail": true;
    "movie-list": true;
    "similar-movie-list": true;
  }
}
