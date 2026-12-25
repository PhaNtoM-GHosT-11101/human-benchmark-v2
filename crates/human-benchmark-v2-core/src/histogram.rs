use serde::{Deserialize, Serialize};
use crate::games::GameId;

pub const HISTOGRAM_BINS: usize = 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DistributionBucket {
    pub start: f64,
    pub end: f64,
    pub count: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DistributionReport {
    pub game_id: GameId,
    pub unit: String,
    pub higher_is_better: bool,
    pub real_runs: u64,
    pub mean: f64,
    pub median: f64,
    pub bins: Vec<DistributionBucket>,
}

/// Exact empirical histogram & percentile tracker built strictly from recorded real runs.
/// No synthetic Gaussian prior counts are mixed into reported bins, mean, median, or percentiles.
#[derive(Debug, Clone)]
pub struct GameHistogram {
    pub game_id: GameId,
    pub domain_min: f64,
    pub domain_max: f64,
    pub higher_is_better: bool,
    pub real_bins: [u64; HISTOGRAM_BINS],
    pub real_runs: u64,
    pub real_sum: f64,
    values: Vec<f64>,
}

impl GameHistogram {
    pub fn new(game_id: GameId) -> Self {
        let spec = game_id.spec();
        Self {
            game_id,
            domain_min: spec.domain_min,
            domain_max: spec.domain_max,
            higher_is_better: spec.higher_is_better,
            real_bins: [0; HISTOGRAM_BINS],
            real_runs: 0,
            real_sum: 0.0,
            values: Vec::new(),
        }
    }

    fn bin_index(&self, value: f64) -> usize {
        let clamped = value.clamp(self.domain_min, self.domain_max);
        let norm = (clamped - self.domain_min) / (self.domain_max - self.domain_min).max(1e-9);
        let idx = (norm * HISTOGRAM_BINS as f64).floor() as usize;
        idx.min(HISTOGRAM_BINS - 1)
    }

    pub fn record(&mut self, raw_value: f64) {
        if !raw_value.is_finite() {
            return;
        }
        let idx = self.bin_index(raw_value);
        self.real_bins[idx] = self.real_bins[idx].saturating_add(1);
        self.real_runs = self.real_runs.saturating_add(1);
        self.real_sum += raw_value;
        self.values.push(raw_value);
    }

    /// Returns exact empirical mid-rank percentile in [0.1, 99.9] across real recorded runs.
    /// Higher percentile = better performance relative to actual players.
    pub fn percentile(&self, raw_value: f64) -> f64 {
        if self.values.is_empty() {
            return 50.0;
        }
        let mut worse = 0.0_f64;
        let mut ties = 0.0_f64;
        for &v in &self.values {
            if (v - raw_value).abs() < 1e-9 {
                ties += 1.0;
            } else if self.higher_is_better {
                if v < raw_value {
                    worse += 1.0;
                }
            } else if v > raw_value {
                worse += 1.0;
            }
        }
        let pct = ((worse + 0.5 * ties) / self.values.len() as f64) * 100.0;
        (pct.clamp(0.1, 99.9) * 10.0).round() / 10.0
    }

    pub fn report(&self) -> DistributionReport {
        let spec = self.game_id.spec();
        let step = (self.domain_max - self.domain_min) / HISTOGRAM_BINS as f64;
        let mut bins = Vec::with_capacity(HISTOGRAM_BINS);

        for i in 0..HISTOGRAM_BINS {
            let start = self.domain_min + (i as f64) * step;
            let end = start + step;
            bins.push(DistributionBucket {
                start: (start * 10.0).round() / 10.0,
                end: (end * 10.0).round() / 10.0,
                count: self.real_bins[i] as f64,
            });
        }

        let mean = if self.real_runs > 0 {
            ((self.real_sum / self.real_runs as f64) * 10.0).round() / 10.0
        } else {
            0.0
        };

        let median = if self.values.is_empty() {
            0.0
        } else {
            let mut sorted = self.values.clone();
            sorted.sort_by(|a, b| a.total_cmp(b));
            let mid = sorted.len() / 2;
            let med = if sorted.len().is_multiple_of(2) {
                (sorted[mid - 1] + sorted[mid]) * 0.5
            } else {
                sorted[mid]
            };
            (med * 10.0).round() / 10.0
        };

        DistributionReport {
            game_id: self.game_id,
            unit: spec.unit.to_string(),
            higher_is_better: spec.higher_is_better,
            real_runs: self.real_runs,
            mean,
            median,
            bins,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_histogram_has_zero_fake_counts() {
        let h = GameHistogram::new(GameId::ReactionTime);
        let rep = h.report();
        assert_eq!(rep.real_runs, 0);
        assert_eq!(rep.mean, 0.0);
        assert_eq!(rep.median, 0.0);
        assert_eq!(rep.bins.iter().map(|b| b.count).sum::<f64>(), 0.0);
        assert_eq!(h.percentile(200.0), 50.0);
    }

    #[test]
    fn reaction_time_lower_is_higher_percentile_from_real_runs() {
        let mut h = GameHistogram::new(GameId::ReactionTime);
        for v in [180.0, 220.0, 250.0, 290.0, 340.0] {
            h.record(v);
        }
        let rep = h.report();
        assert_eq!(rep.real_runs, 5);
        assert_eq!(rep.mean, 256.0);
        assert_eq!(rep.median, 250.0);
        assert_eq!(rep.bins.iter().map(|b| b.count).sum::<f64>(), 5.0);
        assert_eq!(h.percentile(180.0), 90.0);
        assert_eq!(h.percentile(250.0), 50.0);
        assert_eq!(h.percentile(340.0), 10.0);
    }
}
