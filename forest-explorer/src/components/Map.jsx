import { MapContainer, TileLayer, CircleMarker, Popup, Tooltip, useMap } from 'react-leaflet';
import { useEffect } from 'react';


const DEFAULT_CENTER = [45.65, 25.60];

const RecenterMap = ({ center }) => {
    const map = useMap();
    useEffect(() => {
        if (center) map.setView(center, 10);
    }, [center, map]);
    return null;
};

const Map = ({ points = [], center }) => {
    return (
        <div className="h-[500px] w-full rounded-2xl overflow-hidden shadow-lg border border-slate-200 z-0">
            <MapContainer center={DEFAULT_CENTER} zoom={10} style={{ height: "100%", width: "100%" }}>
                <RecenterMap center={center} />
                <TileLayer
                    url="https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
                    attribution='&copy; OpenStreetMap contributors'
                />

                {points.map((t, index) => {
                    // Filtrare rapidă coordonate invalide
                    if (!t.lat || !t.lon) return null;

                    const isHighRisk = t.elevation > 800;
                    // Roșu aprins pentru munte, portocaliu pentru deal
                    const color = isHighRisk ? '#dc2626' : '#f97316';

                    return (
                        <CircleMarker
                            key={index}
                            center={[t.lat, t.lon]}
                            pathOptions={{ color: color, fillColor: color, fillOpacity: 0.7, weight: 1 }}
                            radius={isHighRisk ? 10 : 6} // Facem punctele de munte mai mari
                        >
                            <Popup>
                                <div className="p-1 text-center">
                                    <strong className="block text-sm text-red-600 mb-1">{isHighRisk ? 'ZONĂ RISC ALPIN' : 'Zonă Exploatare'}</strong>
                                    <p className="text-xs font-bold">{t.top_operator}</p>
                                    <p className="text-xs">Altitudine: {Math.round(t.elevation)} m</p>
                                    <p className="text-xs">Volum activitate: {t.count} transporturi</p>
                                </div>
                            </Popup>
                        </CircleMarker>
                    );
                })}
            </MapContainer>
        </div>
    );
};

export default Map;