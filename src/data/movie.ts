import { z } from "zod";

export const movieSummarySchema = z.object({
  id: z.number(),
  title: z.string(),
  year: z.string().optional(),
  rating: z.number().optional(),
  genres: z.array(z.string()).default([]),
  posterUrl: z.string().url().optional(),
  overview: z.string().optional(),
});

export const movieDetailSchema = z.object({
  id: z.number(),
  title: z.string(),
  year: z.string().optional(),
  rating: z.number().optional(),
  imdbRating: z.number().optional(),
  metascore: z.number().optional(),
  tomatometerScore: z.number().optional(),
  audienceScore: z.number().optional(),
  runtimeMinutes: z.number().optional(),
  genres: z.array(z.string()).default([]),
  director: z.string().optional(),
  cast: z.array(z.string()).default([]),
  overview: z.string().optional(),
  posterUrl: z.string().url().optional(),
  imdbUrl: z.string().url().optional(),
});

export const watchProviderSchema = z.object({
  name: z.string(),
  logoUrl: z.string().url().optional(),
  searchUrl: z.string().url().optional(),
});

export const watchProvidersSchema = z.object({
  movieTitle: z.string(),
  region: z.string(),
  flatrate: z.array(watchProviderSchema).default([]),
  rent: z.array(watchProviderSchema).default([]),
  buy: z.array(watchProviderSchema).default([]),
  free: z.array(watchProviderSchema).default([]),
});

export const searchMoviesOutputSchema = { movies: z.array(movieSummarySchema) };
export const getMovieDetailsOutputSchema = { movie: movieDetailSchema };
export const whereToWatchOutputSchema = { watchInfo: watchProvidersSchema };

export type MovieSummary = z.infer<typeof movieSummarySchema>;
export type MovieDetail = z.infer<typeof movieDetailSchema>;
export type WatchProvider = z.infer<typeof watchProviderSchema>;
export type WatchProviders = z.infer<typeof watchProvidersSchema>;
