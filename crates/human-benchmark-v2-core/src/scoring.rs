use std::collections::HashMap;
use serde::{Deserialize, Serialize};
use crate::games::{GameId, Pillar};

/// Computes Weber's Law numerosity score in [0, 100].
pub fn score_percept_count(guess: f64, actual: f64) -> f64 {
    if guess <= 0.0 || actual <= 0.0 {
        return 0.0;
    }
    let rel_err = ((guess - actual).abs()) / actual.max(1.0);
    // Perfect guess = 100, 10% error ~ 84, 25% error ~ 60, 50%+ decays smoothly
    let raw = 100.0 * (-4.1 * rel_err.powf(1.35)).exp();
    raw.clamp(0.0, 100.0)
}

/// Computes trajectory extrapolation score in [0, 100] from normalized target error [0..1].
pub fn score_percept_track(guess_norm: f64, actual_norm: f64) -> f64 {
    let err = (guess_norm - actual_norm).abs();
    // 0.015 (1.5% of arena height) => ~94 pts; 0.05 => ~78 pts; 0.15 => ~42 pts
    let raw = 100.0 * (-8.5 * err.powf(1.18)).exp();
    raw.clamp(0.0, 100.0)
}

/// Computes circular angular orientation score in [0, 100].
pub fn score_percept_angle(guess_deg: f64, actual_deg: f64) -> f64 {
    let diff = (guess_deg - actual_deg).rem_euclid(360.0);
    let angular_err = diff.min(360.0 - diff);
    // 1 deg err => ~96.5; 3 deg => ~89; 10 deg => ~64; 30+ deg => low
    let raw = 100.0 * (-0.042 * angular_err.powf(1.15)).exp();
    raw.clamp(0.0, 100.0)
}

/// Computes rhythm / tempo continuation score in [0, 100] from tap timestamps (ms) and target period (ms).
pub fn score_percept_tempo(tap_intervals_ms: &[f64], target_period_ms: f64) -> f64 {
    if tap_intervals_ms.is_empty() || target_period_ms <= 100.0 {
        return 0.0;
    }
    let rel_errors: Vec<f64> = tap_intervals_ms
        .iter()
        .map(|&interval| (interval - target_period_ms).abs() / target_period_ms)
        .collect();
    let mean_rel_err = rel_errors.iter().sum::<f64>() / rel_errors.len() as f64;
    // Penalize outliers slightly via RMS blend
    let rms_rel_err = (rel_errors.iter().map(|e| e * e).sum::<f64>() / rel_errors.len() as f64).sqrt();
    let blended = 0.6 * mean_rel_err + 0.4 * rms_rel_err;
    let raw = 100.0 * (-5.2 * blended.powf(1.15)).exp();
    raw.clamp(0.0, 100.0)
}

/// Computes proportion split score in [0, 100] from percentage guess [0..100] vs target [0..100].
pub fn score_percept_split(guess_pct: f64, actual_pct: f64) -> f64 {
    let err_pct = (guess_pct - actual_pct).abs();
    // 0.5% off => ~96, 2% off => ~86, 5% off => ~68, 15% off => ~29
    let raw = 100.0 * (-0.075 * err_pct.powf(1.15)).exp();
    raw.clamp(0.0, 100.0)
}

/// Normalizes any discipline's raw score onto a universal 0.0..=100.0 scale.
pub fn normalize_game_score(game: GameId, raw: f64) -> f64 {
    let score = match game {
        GameId::ReactionTime => {
            // 140ms => 99, 180ms => 91, 220ms => 81, 260ms => 69, 350ms => 42
            let clamped = raw.clamp(95.0, 1000.0);
            100.0 * (-((clamped - 125.0).max(0.0) / 235.0).powf(1.35)).exp()
        }
        GameId::AimTrainer => {
            // 210ms => 99, 300ms => 90, 420ms => 75, 600ms => 50
            let clamped = raw.clamp(160.0, 2000.0);
            100.0 * (-((clamped - 180.0).max(0.0) / 390.0).powf(1.25)).exp()
        }
        GameId::SequenceMemory => {
            // Level 4 => 32, Level 9 => 66, Level 14 => 87, Level 20 => 98
            100.0 * (1.0 - (-0.135 * raw.max(0.0)).exp())
        }
        GameId::VisualMemory => {
            // Level 6 => 52, Level 10 => 76, Level 15 => 92, Level 20 => 98
            100.0 * (1.0 - (-0.155 * raw.max(0.0)).exp())
        }
        GameId::ChimpTest => {
            // 4 => 28, 9 => 68, 13 => 88, 18 => 97
            100.0 * (1.0 - (-0.145 * (raw - 1.5).max(0.0)).exp())
        }
        GameId::NumberMemory => {
            // 6 digits => 52, 10 digits => 78, 14 digits => 92, 18 digits => 98
            100.0 * (1.0 - (-0.16 * (raw - 1.0).max(0.0)).exp())
        }
        GameId::VerbalMemory => {
            // 20 => 40, 50 => 72, 90 => 91, 140 => 98
            100.0 * (1.0 - (-0.025 * raw.max(0.0)).exp())
        }
        GameId::TypingSpeed => {
            // 40 WPM => 45, 70 WPM => 70, 105 WPM => 88, 145 WPM => 96
            100.0 * (1.0 - (-0.019 * raw.max(0.0)).exp())
        }
        GameId::Wordle
        | GameId::PerceptCount
        | GameId::PerceptTrack
        | GameId::PerceptAngle
        | GameId::PerceptTempo
        | GameId::PerceptSplit => raw.clamp(0.0, 100.0),
    };
    (score * 10.0).round() / 10.0
}

pub fn rank_grade(score: f64) -> &'static str {
    if score >= 96.5 {
        "S+"
    } else if score >= 92.0 {
        "S"
    } else if score >= 84.0 {
        "A"
    } else if score >= 70.0 {
        "B"
    } else if score >= 50.0 {
        "C"
    } else {
        "D"
    }
}

pub fn emoji_for_score(score: f64) -> &'static str {
    if score >= 92.0 {
        "🟦"
    } else if score >= 84.0 {
        "🟩"
    } else if score >= 70.0 {
        "🟨"
    } else if score >= 50.0 {
        "🟧"
    } else {
        "🟥"
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PillarScores {
    pub reflex: f64,
    pub memory: f64,
    pub precision: f64,
    pub perception: f64,
    pub flow: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NeuroProfile {
    pub neuro_index: u32,
    pub tier: String,
    pub pillars: PillarScores,
    pub disciplines_completed: usize,
}

pub fn tier_for_neuro_index(index: u32) -> &'static str {
    match index {
        920..=1000 => "Apex",
        830..=919 => "Savant",
        720..=829 => "Prodigy",
        580..=719 => "Tactician",
        400..=579 => "Operative",
        _ => "Initiate",
    }
}

pub fn compute_neuro_profile(best_normalized: &HashMap<GameId, f64>) -> NeuroProfile {
    let avg_for_pillar = |target: Pillar| -> f64 {
        let vals: Vec<f64> = GameId::ALL
            .iter()
            .filter(|g| g.spec().pillar == target)
            .filter_map(|g| best_normalized.get(g).copied())
            .collect();
        if vals.is_empty() {
            0.0
        } else {
            let sum: f64 = vals.iter().sum();
            ((sum / vals.len() as f64) * 10.0).round() / 10.0
        }
    };

    let pillars = PillarScores {
        reflex: avg_for_pillar(Pillar::Reflex),
        memory: avg_for_pillar(Pillar::Memory),
        precision: avg_for_pillar(Pillar::Precision),
        perception: avg_for_pillar(Pillar::Perception),
        flow: avg_for_pillar(Pillar::Flow),
    };

    let active_pillars: Vec<f64> = [
        pillars.reflex,
        pillars.memory,
        pillars.precision,
        pillars.perception,
        pillars.flow,
    ]
    .into_iter()
    .filter(|&v| v > 0.0)
    .collect();

    let completed = best_normalized.len();
    let coverage_factor = (0.55 + 0.45 * (completed as f64 / GameId::ALL.len() as f64)).min(1.0);
    let mean_pillar = if active_pillars.is_empty() {
        0.0
    } else {
        active_pillars.iter().sum::<f64>() / active_pillars.len() as f64
    };
    let neuro_index = (mean_pillar * 10.0 * coverage_factor).round().clamp(0.0, 1000.0) as u32;

    NeuroProfile {
        neuro_index,
        tier: tier_for_neuro_index(neuro_index).to_string(),
        pillars,
        disciplines_completed: completed,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn perceptual_scores_monotonically_reward_precision() {
        assert_eq!(score_percept_count(42.0, 42.0), 100.0);
        assert!(score_percept_count(40.0, 42.0) > score_percept_count(30.0, 42.0));
        assert!(score_percept_angle(359.0, 1.0) > 90.0); // wrap-around 2 deg error
        assert!(score_percept_split(50.5, 50.0) > 95.0);
        assert!(score_percept_tempo(&[502.0, 498.0, 505.0, 496.0], 500.0) > 94.0);
    }

    #[test]
    fn neuro_index_scales_with_coverage_and_skill() {
        let mut scores = HashMap::new();
        for g in GameId::ALL {
            scores.insert(g, 92.0);
        }
        let profile = compute_neuro_profile(&scores);
        assert_eq!(profile.neuro_index, 920);
        assert_eq!(profile.tier, "Apex");
    }
}
