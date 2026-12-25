# Psychophysics & Scoring Science

Every discipline in Human Benchmark v2 maps raw performance metrics onto a unified, calibrated `0.0–100.0` scale, allowing apples-to-apples comparison across milliseconds, levels, digits, WPM, and perceptual precision.

## 1. Perceptual Precision Curves (0–100)

### Swarm Count (Weber's Law Numerosity)
Human visual number estimation follows Weber–Fechner scaling, where discriminable error scales proportionally with stimulus magnitude:
$$
\text{err}_{\text{rel}} = \frac{|g - a|}{\max(a, 1)}, \qquad S_{\text{count}} = 100 \cdot \exp\left(-4.1 \cdot \text{err}_{\text{rel}}^{1.35}\right)
$$

### Ghost Trajectory (Occluded Ballistic Extrapolation)
Both client `<canvas>` and Rust backend integrate projectile motion using identical fixed timestep $\Delta t = \frac{1}{120}\text{s}$ with wall restitution $e = 0.92$:
$$
S_{\text{track}} = 100 \cdot \exp\left(-8.5 \cdot |y_{\text{guess}} - y_{\text{impact}}|^{1.18}\right)
$$

### Vector Lock (Circular Orientation)
Accounts for $360^\circ$ wrap-around:
$$
\Delta\theta = \min\big((g - a) \bmod 360,\; 360 - ((g - a) \bmod 360)\big), \qquad S_{\text{angle}} = 100 \cdot \exp\left(-0.042 \cdot \Delta\theta^{1.15}\right)
$$

### Pulse Metronome (Silent Continuation Rhythm)
Blends mean relative interval drift and root-mean-square jitter across silent taps against target beat period $T = 60{,}000 / \text{BPM}$:
$$
e_i = \frac{|t_i - T|}{T}, \quad b = 0.6\,\bar{e} + 0.4\,\sqrt{\overline{e^2}}, \qquad S_{\text{tempo}} = 100 \cdot \exp\left(-5.2 \cdot b^{1.15}\right)
$$

### Chroma Split (Unmarked Proportion)
$$
S_{\text{split}} = 100 \cdot \exp\left(-0.075 \cdot |g_{\%} - a_{\%}|^{1.15}\right)
$$

---

## 2. Ranks & Grades

| Score Range | Grade | Emoji Badge |
| :--- | :--- | :--- |
| `96.5 – 100.0` | **S+** | 🟦 |
| `92.0 – 96.4` | **S** | 🟦 |
| `84.0 – 91.9` | **A** | 🟩 |
| `70.0 – 83.9` | **B** | 🟨 |
| `50.0 – 69.9` | **C** | 🟧 |
| `0.0 – 49.9` | **D** | 🟥 |

---

## 3. Neuro-Index (0–1000) & Five Cognitive Pillars

Each discipline maps to one of five pillars: **Reflex**, **Precision**, **Memory**, **Perception**, and **Flow**.
- Each pillar score equals the mean of your personal-best normalized scores within that pillar.
- Composite **Neuro-Index** applies a coverage factor encouraging breadth across all 14 disciplines:
$$
\text{Coverage} = \min\!\left(1.0,\; 0.55 + 0.45 \cdot \frac{\text{Disciplines Completed}}{14}\right)
$$
$$
\text{Neuro-Index} = \text{round}\big(\overline{\text{Active Pillars}} \times 10 \times \text{Coverage}\big)
$$

| Neuro-Index | Tier |
| :--- | :--- |
| `920 – 1000` | **Apex** |
| `830 – 919` | **Savant** |
| `720 – 829` | **Prodigy** |
| `580 – 719` | **Tactician** |
| `400 – 579` | **Operative** |
| `0 – 399` | **Initiate** |
