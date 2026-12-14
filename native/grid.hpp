#pragma once
// Keel host protocol. This header has no vendor-specific dependencies.
// A provider supplies the callback described in README.md.
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <cmath>
#include <iostream>
#include <limits>
#include <locale>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

namespace keel {
struct Request {
    double x, z, span;
    int size;
    double time, wind, direction, wave, period;
};
struct Point { double x, z; };
struct Displacement { double x, y, z; };

namespace detail {
// The relay always serializes exactly these nine numeric fields in this order.
inline Request read(const std::string& line) {
    std::istringstream input(line);
    input.imbue(std::locale::classic());
    auto field = [&](const char* name, auto& number) {
        char c;
        while (*name) {
            if (!input.get(c) || c != *name++) throw std::runtime_error("Invalid grid header");
        }
        if (!(input >> number) || !std::isfinite(number)) throw std::runtime_error("Invalid value");
    };
    Request r{};
    field("{\"x\":", r.x);
    field(",\"z\":", r.z);
    field(",\"span\":", r.span);
    field(",\"size\":", r.size);
    field(",\"time\":", r.time);
    field(",\"wind\":", r.wind);
    field(",\"direction\":", r.direction);
    field(",\"wave\":", r.wave);
    field(",\"period\":", r.period);
    char end;
    if (!input.get(end) || end != '}' || input.peek() != EOF ||
        r.size < 2 || r.size > 256 || r.span <= 0 || r.period <= 0)
        throw std::runtime_error("Malformed grid request");
    return r;
}
inline void send(const std::vector<float>& heights) {
    static_assert(sizeof(float) == 4 && std::numeric_limits<float>::is_iec559,
                  "Grid protocol requires IEEE 754 binary32 floats");
    std::vector<char> bytes(4 * heights.size());
    for (std::size_t i = 0; i < heights.size(); ++i) {
        if (!std::isfinite(heights[i])) throw std::runtime_error("Missing or invalid wave height");
        std::uint32_t bits;
        std::memcpy(&bits, &heights[i], 4);
        for (int j = 0; j < 4; ++j) bytes[4 * i + j] = static_cast<char>(bits >> (j * 8));
    }
    std::cout.write(bytes.data(), static_cast<std::streamsize>(bytes.size())).flush();
    if (!std::cout) throw std::runtime_error("Error writing wave field");
}
} // namespace detail

// For readbacks indexed by undeformed horizontal position u. Find u such
// that u + horizontalDisplacement(u) equals each requested world point.
// A provider returning heights already at world coordinates skips this helper.
template<class Evaluate>
void fromOffsets(const std::vector<Point>& points, std::vector<float>& heights,
                 Evaluate&& evaluate, int iterations = 10, double tolerance = 0.001) {
    std::vector<Point> uv(points);
    std::vector<Displacement> offsets(points.size());
    for (int k = 0; k < iterations; ++k) {
        evaluate(static_cast<const std::vector<Point>&>(uv), offsets);
        if (offsets.size() != points.size()) throw std::runtime_error("Wrong displacement count");
        bool resolved = true;
        for (std::size_t i = 0; i < points.size(); ++i) {
            const auto& d = offsets[i];
            if (!std::isfinite(d.x) || !std::isfinite(d.y) || !std::isfinite(d.z))
                throw std::runtime_error("Invalid surface displacement");
            const Point next{points[i].x - d.x, points[i].z - d.z};
            double dx = next.x - uv[i].x, dz = next.z - uv[i].z;
            if (dx * dx + dz * dz > tolerance * tolerance) resolved = false;
            heights.at(i) = static_cast<float>(d.y);
            uv[i] = next;
        }
        if (resolved) return;
    }
    throw std::runtime_error("Cannot recover a single-valued water surface");
}

// A callback may keep its own simulation state between requests. A reduced
// time signals a simulation reset or a new project.
template<class Sample>
int serve(Sample&& sample) {
    try {
#ifdef _WIN32
        if (_setmode(_fileno(stdout), _O_BINARY) < 0) throw std::runtime_error("Binary output failed");
#endif
        std::string line;
        std::vector<Point> points;
        std::vector<float> heights;
        while (std::getline(std::cin, line)) {
            const Request r = detail::read(line);
            points.clear();
            const auto step = r.span / (r.size - 1);
            for (int row = 0; row < r.size; ++row)
                for (int col = 0; col < r.size; ++col)
                    points.push_back({r.x - 0.5 * r.span + col * step, r.z - 0.5 * r.span + row * step});
            heights.assign(points.size(), std::numeric_limits<float>::quiet_NaN());
            sample(r, static_cast<const std::vector<Point>&>(points), heights);
            if (heights.size() != points.size()) throw std::runtime_error("Wrong wave height count");
            detail::send(heights);
        }
        return 0;
    } catch (const std::exception& e) {
        std::cerr << "Surface adapter stopped: " << e.what() << '\n';
        return 1;
    }
}
} // namespace keel
