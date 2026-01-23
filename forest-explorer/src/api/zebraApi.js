import axios from 'axios';

const API_BASE = 'https://zebrahack.iqnox.tech/api';
const API_KEY = 'tema4-tw';

const client = axios.create({
    baseURL: API_BASE,
    headers: { 'X-App-Key': API_KEY }
});

// Funcție pentru intervalul de timp (rămâne la fel)
export const fetchDateRange = async () => {
    try {
        const response = await client.get('/insights/range');
        return response.data;
    } catch (error) {
        console.error("❌ Nu am putut afla datele:", error);
        return null;
    }
};

// Cerem puncte de Heatmap în loc de transporturi individuale
export const fetchHeatmap = async (minLat, minLng, maxLat, maxLng, start, end) => {
    try {
        const bboxString = `${minLng},${minLat},${maxLng},${maxLat}`;

        const params = {
            bbox: bboxString,
            zoom: 12, // Zoom fix pentru consistență
        };

        if (start && end) {
            params.start = start;
            params.end = end;
        }

        const response = await client.get('/heatmap', { params });

        // API-ul returnează un GeoJSON. Punctele sunt în 'features'.
        const features = response.data.features || [];
        return features;

    } catch (error) {
        console.error("❌ Eroare Heatmap:", error);
        return [];
    }
};



// Aducem volume exacte
export const fetchAreaCompanies = async (minLat, minLng, maxLat, maxLng, start, end, page = 1, limit = 100) => {
    try {
        const bboxString = `${minLng},${minLat},${maxLng},${maxLat}`;
        const params = {
            bbox: bboxString,
            limit: limit || 100,
            page
        };

        if (start && end) {
            params.start = start;
            params.end = end;
        }

        const response = await client.get('/area/companies', { params });
        return response.data.companies || [];
    } catch (error) {
        console.error("❌ Eroare Companii:", error);
        return [];
    }
};