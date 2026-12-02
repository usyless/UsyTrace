#pragma once

#include <cstddef>
#include <cmath>
#include <cstdint>
#include <iterator>

enum class Compensation : std::uint8_t {
    None = 0,
    BK5128 = 1,
    KEMAR_DF_KB006x = 2,
    KEMAR_DF_KB50xx_RA0402 = 3,
    KEMAR_DF_KB50xx_RA0045 = 4
};

namespace CompensationTools {
    struct Point {
        double frequency;
        double gain;
    };

    // Inferred 5128 diffuse-field target with a -1 dB/octave tilt. This is not
    // official B&K data. Points are reduced to a maximum interpolation error of
    // 0.05 dB and interpolated on a logarithmic frequency axis.
    static constexpr Point BK5128_TARGET[] = {
        {20, -3.544599}, {60.804018, -3.462181}, {69.242925, -3.51586},
        {70.250086, -3.462504}, {111.515061, -3.407236}, {113.137085, -3.352291},
        {118.146092, -3.407236}, {195.848567, -3.132511}, {236.292183, -2.936728},
        {261.426473, -2.747896}, {265.229008, -2.802841}, {273.000811, -2.692951},
        {302.03978, -2.58306}, {348.962474, -2.297395}, {386.08145, -1.980935},
        {414.988657, -1.868775}, {493.507464, -1.319324}, {586.882588, -0.607094},
        {718.375711, -0.000643}, {728.824726, -0.031007}, {783.394268, 0.15662},
        {794.789, 0.109247}, {958.916529, 0.340304}, {1060.916032, 0.756344},
        {1261.648894, 1.953812}, {1317.506863, 2.171836}, {1522.185107, 3.241115},
        {1684.099226, 4.255137}, {1890.337467, 5.663654}, {2061.427625, 6.948496},
        {2248.002765, 8.414322}, {2597.236057, 11.204014}, {2751.67575, 12.130531},
        {2873.502844, 12.554302}, {3000.723683, 12.664192}, {3088.651599, 12.609247},
        {3272.31238, 12.255533}, {3891.457165, 10.77062}, {4243.66413, 10.191665},
        {4763.351932, 9.670668}, {5194.472115, 9.449907}, {5664.612008, 9.049633},
        {6177.303198, 8.131225}, {6450.795775, 7.8565}, {6736.396904, 7.911445},
        {6933.7884, 8.051255}, {7561.349867, 8.729193}, {7782.91433, 8.872984},
        {8010.971128, 8.900456}, {8127.493386, 8.798498}, {8245.7105, 8.653203},
        {8365.647121, 8.352991}, {8487.32826, 7.910315}, {8610.779292, 7.322344},
        {8992.011061, 5.181935}, {9122.802874, 4.582257}, {9255.497097, 4.13099},
        {9390.121402, 3.900456}, {9526.703863, 3.854672}, {9665.272962, 4.06247},
        {10240, 5.676468}, {10388.94423, 5.909449}, {10540.054903, 5.875923},
        {10693.363532, 5.595695}, {10848.902086, 5.10524}, {11166.799182, 3.824135},
        {11494.011375, 2.73467}, {11661.19562, 2.374145}, {12002.894734, 1.879364},
        {12177.480858, 1.709535}, {12534.308283, 1.565291}, {13279.63704, 1.577834},
        {13668.760107, 1.456789}, {13867.576801, 1.226797}, {14069.28535, 0.86133},
        {14481.546879, -0.09266}, {14692.185828, -0.492649}, {14905.888592, -0.722309},
        {15122.699734, -0.687456}, {15342.664467, -0.50614}, {15792.238852, 0.065121},
        {16021.942256, 0.243947}, {16254.986772, 0.189946}, {16491.420999, -0.029666},
        {16731.294241, -0.384585}, {16974.65652, -0.792899}, {17472.051922, -1.771362},
        {17726.188769, -2.159144}, {17984.022122, -2.458511}, {18245.605748, -2.610533},
        {20186.382308, -2.555588}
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
            default:
                return Compensation::None;
        }
    }

    template <const auto& Target>
    inline auto getTargetInterpolator() noexcept {
        static constexpr auto firstF = Target[0].frequency;
        static constexpr auto firstG = Target[0].gain;
        static constexpr auto lastIdx = std::size(Target) - 1;
        static constexpr auto lastF = Target[lastIdx].frequency;
        static constexpr auto lastG = Target[lastIdx].gain;

        return [pos = std::size_t{0}](const double frequency) mutable noexcept -> double {
            if (!std::isfinite(frequency) || frequency <= 0) return 0;
            if (frequency <= firstF) return firstG;
            if (frequency >= lastF) return lastG;

            while ((pos < (lastIdx - 1)) && (frequency > Target[pos + 1].frequency)) {
                ++pos;
            }

            const auto& lower = Target[pos];
            const auto& upper = Target[pos + 1];
            const auto ratio = std::log(frequency / lower.frequency) / std::log(upper.frequency / lower.frequency);
            return lower.gain + (upper.gain - lower.gain) * ratio;
        };
    }

    inline double getBK5128(const double frequency) noexcept {
        return getTargetInterpolator<BK5128_TARGET>()(frequency);
    }

    template <Compensation comp>
    constexpr auto getCompensation() noexcept {
        if constexpr (comp == Compensation::BK5128) {
            return [interp = getTargetInterpolator<BK5128_TARGET>()](const double frequency, const double spl) mutable noexcept -> double {
                return spl + interp(frequency);
            };
        } else if constexpr (comp == Compensation::KEMAR_DF_KB006x) {
            return [interp = getTargetInterpolator<KEMAR_DF_KB006x_TARGET>()](const double frequency, const double spl) mutable noexcept -> double {
                return spl + interp(frequency);
            };
        } else if constexpr (comp == Compensation::KEMAR_DF_KB50xx_RA0402) {
            return [interp = getTargetInterpolator<KEMAR_DF_KB50xx_RA0402_TARGET>()](const double frequency, const double spl) mutable noexcept -> double {
                return spl + interp(frequency);
            };
        } else if constexpr (comp == Compensation::KEMAR_DF_KB50xx_RA0045) {
            return [interp = getTargetInterpolator<KEMAR_DF_KB50xx_RA0045_TARGET>()](const double frequency, const double spl) mutable noexcept -> double {
                return spl + interp(frequency);
            };
        } else {
            return [](const double, const double spl) noexcept -> double {
                return spl;
            };
        }
    }

    template <Compensation comp>
    inline double apply(const double frequency, const double spl) noexcept {
        return getCompensation<comp>()(frequency, spl);
    }
}
