# Code Attribution and Sources

## 1. Original Code
The following components were originally designed and implemented for this project:

*   **Backend Server (`app.js`)**:
    *   Custom routing logic and SQL query construction for Research Questions.
    *   Strict/Lenient data requirements algorithm for RQ1.
*   **Database Schema (`database/schema.sql`)**:
    *   3NF normalization design and grain strategy (4-key grain for program metrics).
*   **Data Ingestion (`scripts/ingest.js`)**:
    *   Custom logic for handling `PrivacySuppressed` and `NULL` values translation.
*   **Frontend Logic (`public/js/table-utils.js`)**:
    *   Custom table sorting and filtering logic.

## 2. External Libraries & Dependencies

| Library | License | Source / URL |
| :--- | :--- | :--- |
| **Express.js** | MIT | https://expressjs.com/ |
| **MySQL2** | MIT | https://github.com/sidorares/node-mysql2 |
| **EJS** | Apache-2.0 | https://ejs.co/ |
| **Chart.js** | MIT | https://www.chartjs.org/ |
| **Three.js** | MIT | https://threejs.org/ |
| **Helmet** | MIT | https://helmetjs.github.io/ |
| **Compression** | MIT | https://github.com/expressjs/compression |
| **Dotenv** | BSD-2-Clause | https://github.com/motdotla/dotenv |

## 3. Adapted / Referenced Design
*   **`public/js/three-background.js`**:
    *   *Reference*: Basic scene structure (Scene, Camera, Renderer) inspired by Three.js "Creating a scene" guide (https://threejs.org/docs/#manual/en/introduction/Creating-a-scene).
    *   *Modification*: Custom geometry implementation and particle velocity animation logic developed originally for this project.
*   **Vanilla CSS Design**:
    *   Design patterns for card-based layouts and navigation bars inspired by modern CSS frameworks like TailwindCSS (https://tailwindcss.com/) but implemented entirely in vanilla CSS.
