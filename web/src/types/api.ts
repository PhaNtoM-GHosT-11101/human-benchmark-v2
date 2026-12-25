export type GameId =
  | 'reaction_time'
  | 'aim_trainer'
  | 'sequence_memory'
  | 'visual_memory'
  | 'chimp_test'
  | 'number_memory'
  | 'verbal_memory'
  | 'typing_speed'
  | 'wordle'
  | 'percept_count'
  | 'percept_track'
  | 'percept_angle'
  | 'percept_tempo'
  | 'percept_split';

export type Pillar = 'reflex' | 'memory' | 'precision' | 'perception' | 'flow';
export type GameCategory = 'cognitive' | 'perceptual';

export interface BestScoreRow {
  game_id: GameId;
  best_raw_value: number;
  best_normalized_score: number;
  run_count: number;
  updated_at: number;
}

export interface GameCatalogItem {
  id: GameId;
  slug: GameId;
  name: string;
  short_name: string;
  tagline: string;
  category: GameCategory;
  pillar: Pillar;
  unit: string;
  higher_is_better: boolean;
  min_plausible_raw: number;
  max_plausible_raw: number;
  min_duration_ms: number;
  domain_min: number;
  domain_max: number;
  prior_mean: number;
  prior_std: number;
  global_runs: number;
  personal_best: BestScoreRow | null;
}

export interface UserRecord {
  id: string;
  username: string | null;
  display_name: string;
  age: number | null;
  email?: string | null;
  has_google?: boolean;
  avatar_hue: number;
  is_guest: boolean;
  created_at: number;
}

export interface PillarScores {
  reflex: number;
  memory: number;
  precision: number;
  perception: number;
  flow: number;
}

export interface NeuroProfile {
  neuro_index: number;
  tier: string;
  pillars: PillarScores;
  disciplines_completed: number;
}

export interface DistributionBucket {
  start: number;
  end: number;
  count: number;
}

export interface DistributionReport {
  game_id: GameId;
  unit: string;
  higher_is_better: boolean;
  real_runs: number;
  mean: number;
  median: number;
  bins: DistributionBucket[];
}

export interface GameAgeStat {
  bracket: string;
  runs: number;
  avg_raw_value: number;
  avg_score: number;
}

export interface GameTelemetryResponse extends DistributionReport {
  unique_players: number;
  players: GlobalLeaderboardEntry[];
  user_recent_runs: RecentRunRow[];
  age_stats: GameAgeStat[];
}

export interface StartChallengeResponse {
  challenge_token: string;
  challenge_id: string;
  game_id: GameId;
  mode: string;
  issued_at_ms: number;
  seed: number;
}

export interface SubmitRunResponse {
  run_id: string;
  game_id: GameId;
  raw_value: number;
  normalized_score: number;
  percentile: number;
  rank_grade: string;
  is_personal_best: boolean;
  previous_best: number | null;
  neuro_profile: NeuroProfile;
  distribution: DistributionReport;
  unique_players: number;
  players: GlobalLeaderboardEntry[];
  guest_token: string | null;
}

export interface Point2D {
  x: number;
  y: number;
}

export interface DailyChallengePublic {
  day_utc: string;
  challenge_number: number;
  seed_fingerprint: string;
  count: {
    flash_ms: number;
    dots: Point2D[];
  };
  track: {
    start_x: number;
    start_y: number;
    vx: number;
    vy: number;
    gravity: number;
    occlusion_x: number;
    bounce_top: boolean;
  };
  angle: {
    reference_deg: number;
    decoy_deg_a: number;
    decoy_deg_b: number;
    flash_ms: number;
  };
  tempo: {
    bpm: number;
    cue_beats: number;
    blind_beats: number;
  };
  split: {
    target_pct: number;
    ratio_label: string;
    inverted_orientation: boolean;
  };
}

export interface DailyRoundOutcome {
  game_id: GameId;
  name: string;
  score: number;
  guess_display: string;
  actual_display: string;
  delta_display: string;
  emoji: string;
}

export interface DailyEvaluation {
  day_utc: string;
  challenge_number: number;
  total_score: number;
  rank_grade: string;
  emoji_grid: string;
  rounds: DailyRoundOutcome[];
}

export interface DailyFetchResponse {
  challenge: DailyChallengePublic;
  completed: DailyEvaluation | null;
  current_streak: number;
  longest_streak: number;
  total_days_completed: number;
  participants_today: number;
}

export interface DailySubmitResponse {
  evaluation: DailyEvaluation;
  current_streak: number;
  longest_streak: number;
  total_days_completed: number;
  daily_percentile: number;
  participants_today: number;
  guest_token: string | null;
}

export interface GlobalLeaderboardEntry {
  rank: number;
  display_name: string;
  username: string | null;
  age: number | null;
  avatar_hue: number;
  score: number;
  raw_value: number;
  tier: string;
  runs: number;
}

export interface DailyLeaderboardEntry {
  rank: number;
  display_name: string;
  username: string | null;
  age: number | null;
  avatar_hue: number;
  total_score: number;
  rank_grade: string;
  emoji_grid: string;
  duration_ms: number;
}

export interface RecentRunRow {
  id: string;
  game_id: GameId;
  mode: string;
  raw_value: number;
  normalized_score: number;
  percentile: number;
  created_at: number;
}

export interface DailyAttemptRow {
  id: string;
  day_utc: string;
  total_score: number;
  rank_grade: string;
  round_scores_json: string;
  emoji_grid: string;
  duration_ms: number;
  created_at: number;
}

export interface ProfileResponse {
  user: UserRecord;
  neuro_profile: NeuroProfile;
  best_scores: BestScoreRow[];
  recent_runs: RecentRunRow[];
  recent_daily: DailyAttemptRow[];
  current_streak: number;
  longest_streak: number;
  total_daily_completed: number;
}

export interface PulseEvent {
  kind: string;
  player: string;
  game_id: string;
  game_name: string;
  headline: string;
  badge: string;
  timestamp_ms: number;
}

export interface PollOptionStat {
  id: string;
  label: string;
  votes: number;
  pct: number;
}

export interface CommunityPoll {
  poll_id: string;
  question: string;
  total_votes: number;
  user_vote: string | null;
  options: PollOptionStat[];
}

export interface AgeBracketStat {
  bracket: string;
  players: number;
  total_runs: number;
  avg_score: number;
  avg_reaction_ms: number | null;
}

export interface CommunityRunFeedItem {
  run_id: string;
  player: string;
  age: number | null;
  avatar_hue: number;
  game_id: GameId;
  game_name: string;
  raw_value: number;
  unit: string;
  normalized_score: number;
  percentile: number;
  created_at: number;
}

export interface CommunitySummary {
  total_players: number;
  total_runs: number;
  total_daily_entries: number;
  avg_neuro_index: number;
}

export interface CommunitySnapshot {
  summary: CommunitySummary;
  poll: CommunityPoll;
  age_brackets: AgeBracketStat[];
  recent_runs: CommunityRunFeedItem[];
}

export interface PublicAdConfig {
  ads_enabled: boolean;
  adsense_client: string | null;
  slots: {
    home: string | null;
    result: string | null;
    board: string | null;
  };
  direct_sponsor: {
    name: string;
    tagline: string;
    url: string;
  } | null;
  contact_email: string;
  google_client_id: string | null;
  turso_enabled: boolean;
}

export interface AdminSummary {
  unique_visitors: number;
  unique_visitors_24h: number;
  total_page_views: number;
  page_views_24h: number;
  bot_page_views: number;
  total_players: number;
  real_players: number;
  demo_players_in_db: number;
  real_named_players: number;
  real_registered_players: number;
  total_runs: number;
  real_runs: number;
  total_daily_entries: number;
  real_daily_entries: number;
  total_poll_votes: number;
  active_ws: number;
  uptime_sec: number;
  storage_mode: string;
  turso_enabled: boolean;
}

export interface AdminDailyPoint {
  day: string;
  page_views: number;
  unique_visitors: number;
  real_runs: number;
  new_players: number;
}

export interface AdminPathStat {
  path: string;
  views: number;
  unique_visitors: number;
}

export interface AdminReferrerStat {
  referrer: string;
  views: number;
}

export interface AdminGameStat {
  game_id: string;
  game_name: string;
  total_runs: number;
  real_runs: number;
  unique_players: number;
}

export interface AdminPlayerRow {
  id: string;
  display_name: string;
  username: string | null;
  email: string | null;
  age: number | null;
  bracket: string;
  avatar_hue: number;
  account_type: 'demo' | 'google' | 'registered' | 'named' | 'guest' | string;
  is_demo: boolean;
  runs: number;
  daily_entries: number;
  neuro_index: number;
  tier: string;
  created_at: number;
  last_seen_at: number;
}

export interface AdminActivityItem {
  kind: 'visit' | 'run' | 'daily' | 'poll' | string;
  actor: string;
  detail: string;
  meta: string;
  timestamp_ms: number;
}

export interface AdminOverview {
  generated_at_ms: number;
  summary: AdminSummary;
  daily_traffic: AdminDailyPoint[];
  top_paths: AdminPathStat[];
  top_referrers: AdminReferrerStat[];
  game_stats: AdminGameStat[];
  players: AdminPlayerRow[];
  recent_activity: AdminActivityItem[];
}
