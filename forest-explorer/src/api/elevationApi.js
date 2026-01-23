import axios from 'axios';

// Creștem chunk size pentru a face mai puține request-uri
const CHUNK_SIZE = 100;

const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

export const fetchElevations = async (locations) => {
    if (!locations || locations.length === 0) return [];

    const total = locations.length;
    const chunks = [];
    for (let i = 0; i < total; i += CHUNK_SIZE) {
        chunks.push(locations.slice(i, i + CHUNK_SIZE));
    }

    const allElevations = [];

    for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        const lats = chunk.map(l => l.lat).join(',');
        const lngs = chunk.map(l => l.lon).join(',');
        const url = `https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lngs}`;

        let success = false;
        let attempts = 0;
        const MAX_RETRIES = 5; // Putem încerca de mai multe ori dacă așteptăm

        while (!success && attempts < MAX_RETRIES) {
            try {
                attempts++;
                // Delay standard între request-uri pentru a nu face spam
                if (i > 0) await delay(2000);

                const response = await axios.get(url);

                if (response.data && response.data.elevation) {
                    allElevations.push(...response.data.elevation);
                    success = true;
                } else {
                    throw new Error("Invalid response");
                }

            } catch (err) {
                const isRateLimit = err.response && (err.response.status === 429 || err.response.status === 403);

                if (isRateLimit) {
                    console.warn(`🛑 API Limit (429). Așteptăm 65 secunde pentru resetare limită minut...`);
                    // Asteptam pentru a trece de rate limit-ul de 600 request-uri pe minut
                    await delay(65000);
                    // După ce așteptăm, bucla while va continua și va reîncerca request-ul
                } else {
                    if (attempts < MAX_RETRIES) {
                        await delay(2000);
                    } else {
                        console.error(`❌ Eșec pachet ${i + 1}.`);
                        // Doar în caz extrem de eșec repetat (după wait), punem 0 sau fallback
                        allElevations.push(...new Array(chunk.length).fill(0));
                    }
                }
            }
        }

        // Safety check: dacă bucla s-a terminat fără succes și nu am pus nimic (ex: break accidental)
        if (!success && allElevations.length < (i + 1) * chunk.length) {
            allElevations.push(...new Array(chunk.length).fill(0));
        }
    }

    return allElevations;
};