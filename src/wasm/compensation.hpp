#pragma once

#include <cstddef>
#include <cmath>
#include <cstdint>
#include <span>

enum class Compensation : std::uint8_t {
    None = 0,
    BK5128 = 1,
    KEMAR_DF_KB006x = 2,
    KEMAR_DF_KB50xx_RA0402 = 3,
    KEMAR_DF_KB50xx_RA0045 = 4,
    Custom = 255
};

namespace CompensationTools {
    struct Point {
        double frequency;
        double gain;
    };

    static_assert(sizeof(Point) == 2 * sizeof(double), "Point must be tightly packed as two doubles");

    // Inferred 5128 diffuse-field target (untilted). This is not official B&K
    // data. Points are reduced to a maximum interpolation error of 0.05 dB and
    // interpolated on a logarithmic frequency axis.
    static constexpr Point BK5128_TARGET[] = {
        {20, -9.188455}, {60.804018, -7.501871}, {69.242925, -7.36805},
        {70.250086, -7.29386}, {111.515061, -6.571926}, {113.137085, -6.496147},
        {118.146092, -6.488592}, {195.848567, -5.484701}, {236.292183, -5.018084},
        {261.426473, -4.683419}, {265.229008, -4.717531}, {273.000811, -4.565974},
        {302.03978, -4.31025}, {348.962474, -3.816251}, {386.08145, -3.353958},
        {414.988657, -3.137631}, {493.507464, -2.33818}, {586.882588, -1.37595},
        {718.375711, -0.477833}, {728.824726, -0.487363}, {783.394268, -0.19557},
        {794.789, -0.222109}, {958.916529, 0.279781}, {1060.916032, 0.841654},
        {1261.648894, 2.289122}, {1317.506863, 2.569646}, {1522.185107, 3.847259},
        {1684.099226, 5.007114}, {1890.337467, 6.582298}, {2061.427625, 7.99214},
        {2248.002765, 9.582966}, {2597.236057, 12.580991}, {2751.67575, 13.590841},
        {2873.502844, 14.077112}, {3000.723683, 14.249502}, {3088.651599, 14.236224},
        {3272.31238, 13.965843}, {3891.457165, 12.73093}, {4243.66413, 12.276975},
        {4763.351932, 11.922645}, {5194.472115, 11.826884}, {5664.612008, 11.55161},
        {6177.303198, 10.758202}, {6450.795775, 10.545977}, {6736.396904, 10.663422},
        {6933.7884, 10.844899}, {7561.349867, 11.647837}, {7782.91433, 11.833294},
        {8010.971128, 11.902433}, {8127.493386, 11.821308}, {8245.7105, 11.696847},
        {8365.647121, 11.417468}, {8487.32826, 10.995625}, {8610.779292, 10.428488},
        {8992.011061, 8.350579}, {9122.802874, 7.771734}, {9255.497097, 7.3413},
        {9390.121402, 7.1316}, {9526.703863, 7.106649}, {9665.272962, 7.33528},
        {10240, 9.032612}, {10388.94423, 9.286426}, {10540.054903, 9.273733},
        {10693.363532, 9.014339}, {10848.902086, 8.544717}, {11166.799182, 7.305279},
        {11494.011375, 6.25748}, {11661.19562, 5.917789}, {12002.894734, 5.464674},
        {12177.480858, 5.315679}, {12534.308283, 5.213101}, {13279.63704, 5.308978},
        {13668.760107, 5.229599}, {13867.576801, 5.020441}, {14069.28535, 4.675807},
        {14481.546879, 3.763484}, {14692.185828, 3.384328}, {14905.888592, 3.175501},
        {15122.699734, 3.231188}, {15342.664467, 3.433337}, {15792.238852, 4.046265},
        {16021.942256, 4.245924}, {16254.986772, 4.212756}, {16491.420999, 4.013978},
        {16731.294241, 3.679892}, {16974.65652, 3.292411}, {17472.051922, 2.355615},
        {17726.188769, 1.988666}, {17984.022122, 1.710133}, {18245.605748, 1.578944},
        {20186.382308, 1.779722}
    };

    // KEMAR DF (KB006x) target, reduced to a maximum interpolation error of
    // 0.05 dB and interpolated on a logarithmic frequency axis.
    static constexpr Point KEMAR_DF_KB006x_TARGET[] = {
        {2.01311, 0}, {31.5196, 0.011}, {120.733, 0.172}, 
        {171.98, 0.349}, {226.274, 0.587}, {289.234, 0.919}, 
        {372.392, 1.434}, {476.009, 2.107}, {663.527, 3.142}, 
        {965.865, 4.148}, {1115.92, 4.72}, {1225.73, 5.261}, 
        {1298.62, 5.747}, {1375.84, 6.352}, {1566.79, 8.017}, 
        {1720.98, 9.36}, {1849.83, 10.511}, {1959.83, 11.555}, 
        {2199.83, 13.812}, {2305.75, 14.605}, {2443.25, 15.296}, 
        {2509.25, 15.469}, {2576, 15.535}, {2651.25, 15.483}, 
        {2729.75, 15.301}, {3126.25, 13.76}, {3274, 13.392}, 
        {3517, 12.967}, {4276.5, 12.08}, {5376.5, 10.817}, 
        {7063, 10.192}, {7277.75, 10.278}, {7373.25, 10.47}, 
        {7485.75, 10.802}, {7664.25, 11.535}, {7879.25, 12.891}, 
        {7965.5, 13.338}, {8052.5, 13.608}, {8136.75, 13.651}, 
        {8191.5, 13.554}, {8244.5, 13.362}, {8299.5, 13.062}, 
        {8355, 12.658}, {8464.25, 11.599}, {8670.5, 9.139}, 
        {8761.75, 8.203}, {8865.75, 7.439}, {9003.75, 6.804}, 
        {9228.5, 6.058}, {9302.25, 5.941}, {9369, 5.956}, 
        {9485.5, 6.288}, {9702, 7.396}, {9798.25, 7.783}, 
        {9901.5, 7.992}, {9999, 7.957}, {10091.5, 7.706}, 
        {10193, 7.2}, {10284.8, 6.575}, {10474.2, 5.115}, 
        {10559.2, 4.584}, {10641.8, 4.235}, {10727.8, 4.055}, 
        {10821, 4.031}, {10932.8, 4.155}, {11043.2, 4.39}, 
        {11160, 4.759}, {11340.5, 5.585}, {11656.5, 7.378}, 
        {11789.2, 8.046}, {11929.8, 8.593}, {12054, 8.891}, 
        {12181.8, 8.986}, {12302.8, 8.872}, {12429.8, 8.567}, 
        {12787.2, 7.456}, {12925.8, 7.234}, {13077.2, 7.159}, 
        {13189, 7.222}, {13296.8, 7.416}, {13402.2, 7.75}, 
        {13670.2, 8.814}, {13757.5, 9.015}, {13838.2, 9.065}, 
        {13961.8, 8.852}, {14088.2, 8.267}, {14238.2, 7.248}, 
        {14632, 4.292}, {14761, 3.516}, {14885, 2.915}, 
        {15028.2, 2.392}, {15182.5, 2.001}, {15377.2, 1.667}, 
        {15615.5, 1.388}, {16205, 1.01}, {16968, 0.844}, 
        {24000, 0.833}
    };

    // KEMAR DF (KB50xx, RA0402) target, reduced to a maximum interpolation error of
    // 0.05 dB and interpolated on a logarithmic frequency axis.
    static constexpr Point KEMAR_DF_KB50xx_RA0402_TARGET[] = {
        {10, 0}, {68, 0.03}, {165, 0.19}, 
        {227, 0.361}, {307, 0.653}, {395, 1.045}, 
        {500, 1.559}, {762, 2.728}, {962, 3.492}, 
        {1265, 4.787}, {1575, 6.152}, {1725, 6.864}, 
        {1850, 7.632}, {2000, 8.691}, {2500, 11.972}, 
        {2800, 13.411}, {2950, 13.89}, {3070, 14.138}, 
        {3200, 14.28}, {3350, 14.302}, {3500, 14.2}, 
        {3650, 13.993}, {3950, 13.33}, {4180, 12.637}, 
        {4620, 11.121}, {4820, 10.565}, {5450, 9.478}, 
        {5800, 8.739}, {6000, 8.178}, {6220, 7.356}, 
        {6400, 6.528}, {7000, 3.576}, {7200, 2.779}, 
        {7400, 2.212}, {7500, 2.065}, {7620, 2.062}, 
        {7750, 2.305}, {8120, 3.618}, {8250, 3.797}, 
        {8380, 3.637}, {8500, 3.152}, {8620, 2.348}, 
        {8750, 1.163}, {9000, -1.556}, {9120, -2.721}, 
        {9250, -3.622}, {9380, -4.028}, {9500, -3.937}, 
        {9620, -3.455}, {10000, -1.034}, {10150, -0.388}, 
        {10300, -0.117}, {10440, -0.218}, {10600, -0.718}, 
        {10750, -1.478}, {11060, -3.41}, {11200, -4.157}, 
        {11380, -4.713}, {11500, -4.725}, {11720, -3.956}, 
        {12060, -1.895}, {12200, -1.259}, {12410, -0.839}, 
        {12500, -0.867}, {12650, -1.158}, {13150, -2.933}, 
        {13200, -3.041}, {13400, -3.17}, {13600, -2.843}, 
        {14000, -1.638}, {14300, -1.239}, {14500, -1.457}, 
        {14750, -2.216}, {15250, -4.197}, {15500, -4.683}, 
        {15750, -4.629}, {16250, -3.771}, {16500, -3.578}, 
        {16750, -3.774}, {17250, -4.721}, {17500, -4.697}, 
        {17750, -4.051}, {18000, -3.144}, {18250, -2.474}, 
        {18500, -2.339}, {18750, -2.783}, {19250, -4.452}, 
        {19500, -5.036}, {19750, -5.36}, {20000, -5.55}, 
        {20600, -5.818}, {21400, -5.962}
    };

    // KEMAR DF (KB50xx, RA0045) target, reduced to a maximum interpolation error of
    // 0.05 dB and interpolated on a logarithmic frequency axis.
    static constexpr Point KEMAR_DF_KB50xx_RA0045_TARGET[] = {
        {19.25, 0}, {97.5, 0.064}, {157.5, 0.173}, 
        {227, 0.361}, {315, 0.686}, {412, 1.126}, 
        {530, 1.707}, {750, 2.681}, {925, 3.341}, 
        {1090, 4.02}, {1265, 4.879}, {1450, 5.914}, 
        {1600, 6.87}, {1750, 7.962}, {1900, 9.151}, 
        {2360, 12.557}, {2620, 13.954}, {2760, 14.469}, 
        {2900, 14.807}, {3040, 14.984}, {3200, 15.029}, 
        {3500, 14.816}, {3700, 14.523}, {3870, 14.192}, 
        {4180, 13.395}, {4620, 12.015}, {4820, 11.517}, 
        {5450, 10.595}, {5800, 9.925}, {6000, 9.397}, 
        {6220, 8.604}, {6400, 7.797}, {7000, 4.992}, 
        {7200, 4.288}, {7400, 3.836}, {7500, 3.755}, 
        {7620, 3.838}, {7750, 4.185}, {8120, 5.836}, 
        {8250, 6.113}, {8380, 6.026}, {8500, 5.585}, 
        {8620, 4.802}, {8750, 3.621}, {9000, 0.891}, 
        {9120, -0.265}, {9250, -1.145}, {9380, -1.534}, 
        {9500, -1.434}, {9620, -0.938}, {10000, 1.581}, 
        {10150, 2.259}, {10300, 2.546}, {10440, 2.443}, 
        {10600, 1.929}, {10750, 1.15}, {11060, -0.787}, 
        {11200, -1.508}, {11380, -2.007}, {11500, -1.967}, 
        {11720, -1.057}, {12060, 1.31}, {12200, 2.064}, 
        {12410, 2.624}, {12500, 2.641}, {12650, 2.406}, 
        {13150, 0.806}, {13200, 0.723}, {13400, 0.699}, 
        {13600, 1.131}, {14000, 2.547}, {14300, 3.044}, 
        {14500, 2.842}, {14750, 2.059}, {15250, -0.01}, 
        {15500, -0.527}, {15750, -0.501}, {16250, 0.293}, 
        {16500, 0.423}, {16750, 0.112}, {17250, -1.207}, 
        {17500, -1.373}, {17750, -0.847}, {18000, 0.016}, 
        {18250, 0.662}, {18500, 0.737}, {18750, 0.177}, 
        {19250, -1.723}, {19500, -2.327}, {19750, -2.647}, 
        {20000, -2.839}, {20600, -3.114}, {21200, -3.241}, 
        {22000, -3.278}
    };

    template <std::size_t N>
    consteval bool targetIsSorted(const Point (&target)[N]) noexcept {
        for (std::size_t i = 1; i < N; ++i) {
            if (target[i - 1].frequency >= target[i].frequency) return false;
        }
        return true;
    }

    static_assert(targetIsSorted(BK5128_TARGET), "BK5128 compensation frequencies must be strictly increasing");
    static_assert(targetIsSorted(KEMAR_DF_KB006x_TARGET), "KEMAR DF (KB006x) compensation frequencies must be strictly increasing");
    static_assert(targetIsSorted(KEMAR_DF_KB50xx_RA0402_TARGET), "KEMAR DF (KB50xx, RA0402) compensation frequencies must be strictly increasing");
    static_assert(targetIsSorted(KEMAR_DF_KB50xx_RA0045_TARGET), "KEMAR DF (KB50xx, RA0045) compensation frequencies must be strictly increasing");

    constexpr Compensation fromInt(const int value) noexcept {
        switch (value) {
            case static_cast<int>(Compensation::BK5128):
                return Compensation::BK5128;
            case static_cast<int>(Compensation::KEMAR_DF_KB006x):
                return Compensation::KEMAR_DF_KB006x;
            case static_cast<int>(Compensation::KEMAR_DF_KB50xx_RA0402):
                return Compensation::KEMAR_DF_KB50xx_RA0402;
            case static_cast<int>(Compensation::KEMAR_DF_KB50xx_RA0045):
                return Compensation::KEMAR_DF_KB50xx_RA0045;
            case static_cast<int>(Compensation::Custom):
                return Compensation::Custom;
            default:
                return Compensation::None;
        }
    }

    constexpr std::span<const Point> getTarget(const Compensation comp) noexcept {
        switch (comp) {
            case Compensation::BK5128:
                return BK5128_TARGET;
            case Compensation::KEMAR_DF_KB006x:
                return KEMAR_DF_KB006x_TARGET;
            case Compensation::KEMAR_DF_KB50xx_RA0402:
                return KEMAR_DF_KB50xx_RA0402_TARGET;
            case Compensation::KEMAR_DF_KB50xx_RA0045:
                return KEMAR_DF_KB50xx_RA0045_TARGET;
            case Compensation::None:
            case Compensation::Custom:
            default:
                return {};
        }
    }

    inline auto getCompensation(
        const Compensation comp,
        const std::span<const Point> customTarget = {},
        const double tiltDbPerOct = 0.0
    ) noexcept {
        const auto target = (comp == Compensation::Custom) ? customTarget : getTarget(comp);
        const auto tilt = std::isfinite(tiltDbPerOct) ? tiltDbPerOct : 0.0;
        return [target, tilt, pos = std::size_t{0}](const double frequency, const double spl) mutable noexcept -> double {
            if (target.empty() || !std::isfinite(frequency) || frequency <= 0) return spl;
            const auto tiltOffset = (tilt != 0.0) ? (tilt * std::log2(frequency / 1000.0)) : 0.0;
            if (frequency <= target.front().frequency) return spl + target.front().gain + tiltOffset;
            if (frequency >= target.back().frequency) return spl + target.back().gain + tiltOffset;

            if (frequency < target[pos].frequency) pos = 0;
            const auto lastIdx = target.size() - 1;
            while ((pos < (lastIdx - 1)) && (frequency > target[pos + 1].frequency)) {
                ++pos;
            }

            const auto& lower = target[pos];
            const auto& upper = target[pos + 1];
            const auto ratio = std::log(frequency / lower.frequency) / std::log(upper.frequency / lower.frequency);
            return spl + lower.gain + (upper.gain - lower.gain) * ratio + tiltOffset;
        };
    }

    inline double apply(
        const Compensation comp,
        const double frequency,
        const double spl,
        const std::span<const Point> customTarget = {},
        const double tiltDbPerOct = 0.0
    ) noexcept {
        return getCompensation(comp, customTarget, tiltDbPerOct)(frequency, spl);
    }
}
