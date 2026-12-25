import numpy as np
from scipy.integrate import solve_ivp

class UVBSimulation:
    def __init__(self, params=None):
        # Default parameters calibrated to match thesis trends
        self.params = {
            'mu_max': 0.05,      # Max specific growth rate (h^-1)
            'kd_par': 1e-6,      # PSII damage rate by PAR (m^2/umol)
            'alpha': 1500,       # UV-B damage enhancement factor for PSII
            'kr_p': 0.55,        # PSII repair rate (h^-1)
            'kd_dna': 0.008,     # DNA damage rate by UV-B (m^2/W)
            'kr_photo': 0.001,   # Photoreactivation rate (m^2/umol)
            'kr_dark': 0.02,     # Dark repair rate (h^-1)
            'beta': 2.0,         # DNA damage inhibition coefficient
            'I_par_max': 500,    # Peak PAR (umol/m^2/s)
            'I_uvb_max': 1.5,    # Peak UV-B (W/m^2)
            'day_length': 12,    # Hours of light per day
            'sim_days': 5,       # Total simulation days
            'uvb_wavelengths': np.arange(280, 421, 10),
            'uvb_spectral_dist': np.ones(15),
            'bwf_a': 20,         # BWF parameter a
            'bwf_b': -0.07,      # BWF parameter b
            'k_syn_prot': 0.15,  # Protein synthesis rate constant
            'k_deg_prot_base': 0.005, # Base protein degradation
            'k_deg_prot_uv': 0.5,     # UV-induced protein degradation
            'k_syn_lip': 0.08,   # Lipid synthesis rate constant
            'k_stress_lip': 0.1, # Stress-induced lipid accumulation
            'k_syn_carb': 0.12,  # Carbohydrate synthesis rate constant
            'k_metab_carb': 0.002, # Carbohydrate metabolism rate constant
            'initial_prot': 0.5, # Initial protein concentration
            'initial_lip': 0.2,  # Initial lipid concentration
            'initial_carb': 0.3, # Initial carbohydrate concentration
        }
        if params:
            self.params.update(params)
        # The weighted sum over the lamp spectrum is the same at every step; work it out once.
        weights = np.array([self.get_bwf(w) for w in self.params['uvb_wavelengths']])
        self._spectrum_weight = np.sum(self.params['uvb_spectral_dist'] * weights)

    def get_bwf(self, wavelength):
        """Calculate Biological Weighting Function for a given wavelength.

        Continuous exponential decay — no hard cutoff at 290nm.
        Based on Cullen & Neale action spectrum.
        """
        return 10 ** (self.params['bwf_a'] + self.params['bwf_b'] * wavelength)

    def get_effective_uvb(self, uvb_total, current_wavelength=None):
        if uvb_total == 0:
            return 0
        if current_wavelength is not None:
            return uvb_total * self.get_bwf(current_wavelength)
        return uvb_total * self._spectrum_weight

    def get_irradiance(self, t, par_override=None, uvb_override=None, uvb_wavelength_override=None):
        if par_override is not None and uvb_override is not None:
            return par_override, uvb_override, uvb_wavelength_override
        day_time = t % 24
        if 6 <= day_time <= (6 + self.params['day_length']):
            phase = (day_time - 6) / self.params['day_length'] * np.pi
            par = self.params['I_par_max'] * np.sin(phase)
            uvb_total = self.params['I_uvb_max'] * np.sin(phase)
        else:
            par = 0.0
            uvb_total = 0.0
        return par, uvb_total, None

    def _clamp_state(self, P, D, B, C_prot, C_lip, C_carb):
        """Enforce physical bounds on state variables."""
        P = np.clip(P, 0.0, 1.0)
        D = max(D, 0.0)
        B = max(B, 0.0)
        C_prot = max(C_prot, 0.0)
        C_lip = max(C_lip, 0.0)
        C_carb = max(C_carb, 0.0)
        return P, D, B, C_prot, C_lip, C_carb

    def model(self, t, y, par_override=None, uvb_override=None, uvb_wavelength_override=None):
        """ODE system. Signature is (t, y) for solve_ivp compatibility."""
        P, D, B, C_prot, C_lip, C_carb = self._clamp_state(*y)
        par_total, uvb_total, uvb_wavelength = self.get_irradiance(
            t, par_override, uvb_override, uvb_wavelength_override
        )

        effective_uvb = self.get_effective_uvb(uvb_total, uvb_wavelength)

        # PSII dynamics
        # UV-B photon conversion: at ~300nm center, factor is ~3.6 umol/J
        uvb_umol = effective_uvb * 3.6
        I_eff_psii = par_total + self.params['alpha'] * uvb_umol
        dPdt = -self.params['kd_par'] * I_eff_psii * 3600 * P + self.params['kr_p'] * (1 - P)

        # DNA damage dynamics
        dDdt = (self.params['kd_dna'] * effective_uvb * 3600
                - (self.params['kr_photo'] * par_total * 3600 + self.params['kr_dark']) * D)

        # Growth
        mu = self.params['mu_max'] * P * np.exp(-self.params['beta'] * D)
        dBdt = mu * B

        # Cellular component dynamics — smooth dose-response across wavelengths
        # UV degradation factor is proportional to effective UV-B dose (continuous, no hard cutoff)
        deg_factor = self.params['k_deg_prot_uv'] * effective_uvb
        # Stress-induced accumulation scales with UV-B dose (smooth, not boolean)
        stress_acc = self.params['k_stress_lip'] * uvb_total

        dCprotdt = (self.params['k_syn_prot'] * mu * B
                    - (self.params['k_deg_prot_base'] + deg_factor) * C_prot)
        dClipt = self.params['k_syn_lip'] * mu * B + stress_acc * B
        dCcarbdt = (self.params['k_syn_carb'] * mu * B + stress_acc * B
                    - self.params['k_metab_carb'] * C_carb)

        return [dPdt, dDdt, dBdt, dCprotdt, dClipt, dCcarbdt]

    def run(self, plot=False, save_plot=None):
        """Run a multi-day diurnal cycle simulation using solve_ivp."""
        t_span = (0, self.params['sim_days'] * 24)
        t_eval = np.linspace(t_span[0], t_span[1], int(self.params['sim_days'] * 24 * 60))
        y0 = [1.0, 0.0, 1.0,
              self.params['initial_prot'],
              self.params['initial_lip'],
              self.params['initial_carb']]

        sol = solve_ivp(
            self.model, t_span, y0, t_eval=t_eval,
            method='RK45', rtol=1e-8, atol=1e-10, max_step=0.1
        )

        if not sol.success:
            raise RuntimeError(f"ODE solver failed: {sol.message}")

        results = {
            't': sol.t,
            'P': np.clip(sol.y[0], 0, 1),
            'D': np.maximum(sol.y[1], 0),
            'B': np.maximum(sol.y[2], 0),
            'C_prot': np.maximum(sol.y[3], 0),
            'C_lip': np.maximum(sol.y[4], 0),
            'C_carb': np.maximum(sol.y[5], 0),
        }

        # Compute irradiance arrays for plotting
        par_arr = np.zeros_like(sol.t)
        uvb_arr = np.zeros_like(sol.t)
        for i, ti in enumerate(sol.t):
            par_arr[i], uvb_arr[i], _ = self.get_irradiance(ti)
        results['PAR'] = par_arr
        results['UVB'] = uvb_arr

        if plot or save_plot:
            self._plot_results(results, save_plot)

        return results

    def run_short_term_exposure(self, duration_hours, par_val, uvb_val, uvb_wavelength=None):
        """Run a short-term constant-irradiance exposure using solve_ivp.

        Radau, an implicit solver, because strong lamps make the equations stiff: an explicit
        solver needs minutes there, Radau a few hundredths of a second, and the two agree to
        about 1e-8 at ordinary settings.
        """
        t_span = (0, duration_hours)
        t_eval = np.linspace(0, duration_hours, max(int(duration_hours * 60), 100))
        y0 = [1.0, 0.0, 1.0,
              self.params['initial_prot'],
              self.params['initial_lip'],
              self.params['initial_carb']]

        sol = solve_ivp(
            lambda t, y: self.model(t, y, par_val, uvb_val, uvb_wavelength),
            t_span, y0, t_eval=t_eval,
            method='Radau', rtol=1e-8, atol=1e-10
        )

        if not sol.success:
            raise RuntimeError(f"ODE solver failed: {sol.message}")

        return {
            't': sol.t,
            'P': np.clip(sol.y[0], 0, 1),
            'D': np.maximum(sol.y[1], 0),
            'B': np.maximum(sol.y[2], 0),
            'C_prot': np.maximum(sol.y[3], 0),
            'C_lip': np.maximum(sol.y[4], 0),
            'C_carb': np.maximum(sol.y[5], 0),
        }

    def _plot_results(self, results, save_path=None):
        """Generate standard multi-panel simulation plot (needs matplotlib, which the web app does not)."""
        import matplotlib.pyplot as plt
        t = results['t']
        fig, axes = plt.subplots(6, 1, figsize=(12, 18), sharex=True)

        axes[0].plot(t, results['PAR'], 'b-', label='PAR (umol/m²/s)')
        ax0r = axes[0].twinx()
        ax0r.plot(t, results['UVB'], 'r--', label='UV-B (W/m²)')
        axes[0].set_ylabel('PAR')
        ax0r.set_ylabel('UV-B')
        axes[0].set_title('Environmental Forcing')
        axes[0].legend(loc='upper left')
        ax0r.legend(loc='upper right')

        axes[1].plot(t, results['P'], 'm-')
        axes[1].set_ylabel('Functional PSII (P)')
        axes[1].set_title('Photosynthetic Capacity')

        axes[2].plot(t, results['D'], 'c-')
        axes[2].set_ylabel('DNA Damage (D)')
        axes[2].set_title('DNA Integrity')

        axes[3].plot(t, results['B'], 'g-')
        axes[3].set_ylabel('Biomass (B)')
        axes[3].set_title('Microalgae Growth')

        axes[4].plot(t, results['C_prot'], label='Proteins')
        axes[4].plot(t, results['C_lip'], label='Lipids')
        axes[4].plot(t, results['C_carb'], label='Carbohydrates')
        axes[4].set_ylabel('Concentration')
        axes[4].set_title('Cellular Component Dynamics')
        axes[4].legend()

        axes[5].set_xlabel('Time (hours)')

        for ax in axes:
            ax.grid(True, alpha=0.3)

        plt.tight_layout()
        if save_path:
            plt.savefig(save_path, dpi=150)
            print(f"Plot saved to {save_path}")
        else:
            plt.show()
        plt.close()


class FTIRGenerator:
    def __init__(self, params=None):
        self.params = {
            'wavenumbers': np.linspace(400, 4000, 1000),
            'protein_peaks': [(1650, 1.0, 10), (1545, 0.7, 10)],
            'lipid_peaks': [(2925, 1.2, 15), (2850, 1.0, 15), (1740, 0.8, 10)],
            'carbohydrate_peaks': [(1050, 0.9, 20), (1020, 0.8, 20)],
            'baseline_offset': 0.1
        }
        if params:
            self.params.update(params)

    def _gaussian(self, x, center, amplitude, width):
        return amplitude * np.exp(-((x - center) ** 2) / (2 * width ** 2))

    def generate_spectrum(self, C_prot, C_lip, C_carb):
        spectrum = np.zeros_like(self.params['wavenumbers'], dtype=float)
        for center, factor, width in self.params['protein_peaks']:
            spectrum += self._gaussian(self.params['wavenumbers'], center, C_prot * factor, width)
        for center, factor, width in self.params['lipid_peaks']:
            spectrum += self._gaussian(self.params['wavenumbers'], center, C_lip * factor, width)
        for center, factor, width in self.params['carbohydrate_peaks']:
            spectrum += self._gaussian(self.params['wavenumbers'], center, C_carb * factor, width)
        return spectrum + self.params['baseline_offset']


class MassSpecGenerator:
    """Generate synthetic mass spectra from cellular component concentrations."""

    def __init__(self):
        self.m_z = np.linspace(100, 1000, 200)
        # (center_mz, relative_factor, width)
        self.protein_peaks = [(300, 5.0, 50), (450, 3.0, 60)]
        self.lipid_peaks = [(200, 8.0, 40), (550, 6.0, 70)]
        self.carbohydrate_peaks = [(180, 4.0, 30), (360, 3.0, 50)]

    def _gaussian(self, x, center, amplitude, width):
        return amplitude * np.exp(-((x - center) ** 2) / (2 * width ** 2))

    def generate_spectrum(self, C_prot, C_lip, C_carb):
        spectrum = np.zeros_like(self.m_z, dtype=float)
        for center, factor, width in self.protein_peaks:
            spectrum += self._gaussian(self.m_z, center, C_prot * factor, width)
        for center, factor, width in self.lipid_peaks:
            spectrum += self._gaussian(self.m_z, center, C_lip * factor, width)
        for center, factor, width in self.carbohydrate_peaks:
            spectrum += self._gaussian(self.m_z, center, C_carb * factor, width)
        return spectrum
