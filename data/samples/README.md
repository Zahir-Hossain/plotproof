# Example datasets

| File | Kind | Source | License |
|---|---|---|---|
| `penguins.csv` | Real | Palmer Station Antarctica LTER, via the palmerpenguins R package (Horst, Hill and Gorman 2020), downloaded from github.com/allisonhorst/palmerpenguins (`inst/extdata/penguins.csv`), unmodified | CC0 1.0 |
| `clinic-visits.csv` | Synthetic | `scripts/generate-samples.mjs`, seed 20190101 | MIT (part of PlotProof) |
| `reaction-times.csv` | Synthetic | `scripts/generate-samples.mjs`, seed 5150 | MIT (part of PlotProof) |

## The chart under review in each example

The "as specified" chart in each example was constructed by us to demonstrate a check. It is not taken from any publication, and nobody is being accused of anything.

- **Penguins:** mean body mass by species as bars on an axis from 3,500 g. Demonstrates the lie factor, missing values (2 rows), and a ranking (Chinstrap above Adelie) that the data do not establish.
- **Clinic visits:** monthly visits, 2019 to 2024, drawn as one line. Three months (April to June 2020) are absent from the file and one (September 2022) has an empty value, so the line crosses four missing months. In March 2023 a backlog was entered (value multiplied by 1.85), which sets the top of the automatic axis.
- **Reaction times:** four between subjects conditions with 8 to 12 participants, log normal times (σ = 0.18), and one interrupted trial of 1,380 ms in "Low load". Demonstrates truncated bars, an outlier that changes the order of the means, means and medians disagreeing, and neighbouring groups within the uncertainty.

## Penguins citation

Horst AM, Hill AP, Gorman KB (2020). palmerpenguins: Palmer Archipelago (Antarctica) penguin data. R package version 0.1.0. doi:10.5281/zenodo.3960218

Gorman KB, Williams TD, Fraser WR (2014). Ecological sexual dimorphism and environmental variability within a community of Antarctic penguins (genus Pygoscelis). PLoS ONE 9(3): e90081. doi:10.1371/journal.pone.0090081
