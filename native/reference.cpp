// One analytic deep-water Gerstner wave for testing the transport.
// The wave slider sets crest-to-trough height directly.
#include "grid.hpp"
#include <algorithm>

int main() {
    return keel::serve([](const keel::Request& r, const std::vector<keel::Point>& points,
                          std::vector<float>& heights) {
        constexpr double pi = 3.14159265358979323846;
        const double omega = 2 * pi / r.period;
        const double k = omega * omega / 9.80665;
        const double theta = r.direction * pi / 180;
        const double dx = std::sin(theta), dz = -std::cos(theta);
        const double amplitude = 0.5 * r.wave;
        // Limit horizontal steepness for a monotonic surface and fast inversion.
        const double horizontal = std::min(amplitude, 0.35 / k);
        keel::fromOffsets(points, heights, [&](const std::vector<keel::Point>& uv,
                                              std::vector<keel::Displacement>& offsets) {
            for (std::size_t i = 0; i < uv.size(); ++i) {
                double phase = k * (dx * uv[i].x + dz * uv[i].z) - omega * r.time;
                double shift = -horizontal * std::sin(phase);
                offsets[i] = {dx * shift, amplitude * std::cos(phase), dz * shift};
            }
        }, 30, 1e-7);
    });
}
