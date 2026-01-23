import { useState, useEffect } from 'react';
import { fetchHeatmap, fetchAreaCompanies, fetchDateRange } from '../api/zebraApi';
// Force HMR Update
import { fetchElevations } from '../api/elevationApi';
import Map from '../components/Map';
import Stats from '../components/Stats';
import { AlertTriangle, MapPin, Share2, Info, ArrowLeft, TreePine, Axe, Factory, Mountain } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';

const Dashboard = () => {
    // Zone predefinite pentru analiză
    const ZONES = {
        maramures: { name: "Maramureș (Munții Rodnei)", bbox: [47.5, 24.5, 47.8, 25.0] },
        brasov: { name: "Brașov (Munții Bârsei)", bbox: [45.5, 25.4, 45.8, 25.8] },
        suceava: { name: "Suceava (Bucovina)", bbox: [47.5, 25.5, 47.8, 26.0] },
        vrancea: { name: "Vrancea (Munții Vrancei)", bbox: [45.7, 26.5, 46.0, 27.0] }
    };

    const [currentZone, setCurrentZone] = useState('maramures');
    const [data, setData] = useState([]);
    const [loading, setLoading] = useState(false);
    const [dateInfo, setDateInfo] = useState(null);
    const [insightText, setInsightText] = useState("");
    const [estimatedTime, setEstimatedTime] = useState(null);
    const [dataCount, setDataCount] = useState(0);
    const [searchParams] = useSearchParams();
    const [activeBbox, setActiveBbox] = useState(ZONES[currentZone].bbox);

    // Gestionare BBOX din URL (Share Report)
    useEffect(() => {
        const bboxParam = searchParams.get('bbox');
        if (bboxParam) {
            const bboxParts = bboxParam.split(',').map(Number);
            if (bboxParts.length === 4 && bboxParts.every(n => !isNaN(n))) {
                setActiveBbox(bboxParts);
                // Încercăm să găsim zona corespunzătoare
                const foundZone = Object.entries(ZONES).find(([key, zone]) =>
                    zone.bbox.every((val, idx) => Math.abs(val - bboxParts[idx]) < 0.001)
                );

                if (foundZone) {
                    setCurrentZone(foundZone[0]);
                }

                // Trigger loadData automat
                loadData(bboxParts);
            }
        }
    }, []);

    // Când se schimbă zona manual, actualizăm și activeBbox
    useEffect(() => {
        setActiveBbox(ZONES[currentZone].bbox);
    }, [currentZone]);

    // Logică pentru detectarea adevăratului operator dominant (Volum estimat)
    const generateInsights = (items, companyAvgVolumes = {}) => {
        const total = items.length;
        const highRisk = items.filter(i => i.elevation > 800);

        // Agregăm datele pentru a găsi cine exploatează cel mai mult la altitudine (Volum estimat)
        const operatorStats = {};

        highRisk.forEach(item => {
            if (item.properties && item.properties.operators) {
                item.properties.operators.forEach(op => {
                    if (op.role === 'emitent') {
                        const avgVol = companyAvgVolumes[op.name] || 20;
                        const estimatedVol = op.transports * avgVol;

                        if (!operatorStats[op.name]) operatorStats[op.name] = { volume: 0 };
                        operatorStats[op.name].volume += estimatedVol;
                    }
                });
            }
        });

        // Găsim operatorul cu activitatea maxima (Volum)
        let dominantOp = "Niciunul";
        let maxVol = 0;

        Object.entries(operatorStats).forEach(([op, stat]) => {
            if (stat.volume > maxVol) {
                maxVol = stat.volume;
                dominantOp = op;
            }
        });

        if (Object.keys(operatorStats).length === 0) {
            const simpleCounts = {};
            highRisk.forEach(item => {
                const op = item.top_operator || "Necunoscut";
                simpleCounts[op] = (simpleCounts[op] || 0) + 1;
            });
            const maxSimple = Object.entries(simpleCounts).sort((a, b) => b[1] - a[1])[0];
            if (maxSimple) return `Activitate intensă la altitudine (${highRisk.length} puncte), dominată numeric de ${maxSimple[0]}. Estimarea volumului necesită date suplimentare.`;
        }

        if (highRisk.length === 0) {
            return `Am analizat ${total} puncte în zona ${ZONES[currentZone].name}. Nu am detectat activitate la altitudini de risc (>800m).`;
        }

        return `Am analizat ${total} puncte de exploatare în zona ${ZONES[currentZone].name}.
    Dintre acestea, ${highRisk.length} sunt situate în zone montane de risc (>800m).
    Operatorul cu cel mai mare impact estimat la altitudine (volum: ~${maxVol.toLocaleString(undefined, { maximumFractionDigits: 0 })} m³) este ${dominantOp}.
    Recomandăm verificarea avizelor pentru punctele acestui operator.`;
    };

    const [exploiters, setExploiters] = useState([]);
    const [recipients, setRecipients] = useState([]);
    const [mountainRiskStats, setmountainRiskStats] = useState([]);

    const loadData = async (overrideBbox = null) => {
        setLoading(true);
        setData([]);
        setExploiters([]);
        setRecipients([]);
        setmountainRiskStats([]);
        setInsightText("");
        setEstimatedTime(null);
        setDataCount(0);

        const range = await fetchDateRange();
        if (range) setDateInfo({ start: range.start, end: range.end });

        const selectedBbox = overrideBbox || ZONES[currentZone].bbox;

        // 1. Fetch la Heatmap
        const features = await fetchHeatmap(selectedBbox[0], selectedBbox[1], selectedBbox[2], selectedBbox[3], range?.start, range?.end);
        const count = features.length;
        setDataCount(count);

        // Estimare timp
        let timeEst = "aprox. 10 secunde";
        if (count > 1200) timeEst = "aprox. 2 minute și 10 secunde";
        else if (count > 600) timeEst = "aprox. 1 minut și 10 secunde";

        setEstimatedTime(timeEst);

        // 2. Fetch Companies (pentru calibrare volum)
        const companyAvgVolumes = {};

        if (range) {
            const results = await fetchAreaCompanies(selectedBbox[0], selectedBbox[1], selectedBbox[2], selectedBbox[3], range?.start, range?.end, 1);
            const calibrationList = results || [];

            calibrationList.forEach(comp => {
                if (comp.transport_count > 0) {
                    companyAvgVolumes[comp.name] = comp.total_volume / comp.transport_count;
                }
            });
        }

        // 3. Procesam Heatmap
        const aggExploiters = {};
        const aggRecipients = {};
        const riskOperators = {};

        if (features.length > 0) {
            const coords = features.map(f => ({
                lat: f.geometry.coordinates[1],
                lon: f.geometry.coordinates[0]
            }));

            // UI Refresh Delay
            await new Promise(r => setTimeout(r, 100));

            const elevations = await fetchElevations(coords);

            features.forEach((f, index) => {
                const elevation = elevations[index] || 0;

                // Extragem operatorii
                if (f.properties.operators) {
                    f.properties.operators.forEach(op => {
                        // Estimam volumul folosind valoarea medie cunoscuta sau fallback
                        const avgVol = companyAvgVolumes[op.name] || 20;
                        const estimatedVol = op.transports * avgVol;

                        if (op.role === 'emitent') {
                            if (aggExploiters[op.name]) aggExploiters[op.name] += estimatedVol;
                            else aggExploiters[op.name] = estimatedVol;

                            // Analiza risc
                            if (elevation > 800) {
                                if (riskOperators[op.name]) {
                                    riskOperators[op.name].volume += estimatedVol;
                                    riskOperators[op.name].minElev = Math.min(riskOperators[op.name].minElev, elevation);
                                    riskOperators[op.name].maxElev = Math.max(riskOperators[op.name].maxElev, elevation);
                                } else {
                                    riskOperators[op.name] = {
                                        name: op.name,
                                        volume: estimatedVol,
                                        minElev: elevation,
                                        maxElev: elevation
                                    };
                                }
                            }

                        } else if (op.role === 'destinatar') {
                            if (aggRecipients[op.name]) aggRecipients[op.name] += estimatedVol;
                            else aggRecipients[op.name] = estimatedVol;
                        }
                    });
                }
            });

            // Procesarea listelor
            const sortAndSlice = (obj) => Object.entries(obj)
                .map(([name, vol]) => ({ name, total_volume: vol }))
                .sort((a, b) => b.total_volume - a.total_volume)
                .slice(0, 5);

            // Exploiters list este populata din Heatmap data
            setExploiters(sortAndSlice(aggExploiters));

            // Destinatari list este populata din Heatmap data
            setRecipients(sortAndSlice(aggRecipients));

            // Setam companiile cu risc major
            const sortedRisk = Object.values(riskOperators)
                .sort((a, b) => b.volume - a.volume)
                .slice(0, 5);
            setmountainRiskStats(sortedRisk);

            const combined = features.map((f, index) => ({
                id: index,
                lat: f.geometry.coordinates[1],
                lon: f.geometry.coordinates[0],
                elevation: elevations[index] || 0,
                count: f.properties.point_count || 1,
                top_operator: f.properties.top_operator || 'Operator Divers',
                properties: f.properties
            }));

            setData(combined);
            setInsightText(generateInsights(combined, companyAvgVolumes));
        }
        setLoading(false);
        setEstimatedTime(null);
    };

    const handleShare = () => {
        const bboxString = activeBbox.join(',');

        const url = `${window.location.href.split('#')[0]}#/report?bbox=${bboxString}`;

        navigator.clipboard.writeText(url).then(() => {
            alert("🔗 Link-ul raportului a fost copiat în clipboard!\n\n" + url);
        });
    };

    // Calculăm centrul hărții pe baza zonei active (din selector sau shared)
    const mapCenter = [(activeBbox[0] + activeBbox[2]) / 2, (activeBbox[1] + activeBbox[3]) / 2];

    return (
        <div className="min-h-screen bg-slate-50 flex flex-col">
            {/* Header */}
            <header className="bg-slate-900 text-white pt-6 pb-20 px-6 shadow-xl relative overflow-hidden">
                <div className="flex items-center gap-4 mb-6 relative z-10">
                    <Link to="/" className="p-2 bg-white/10 rounded-full hover:bg-white/20 transition">
                        <ArrowLeft size={20} />
                    </Link>
                    <div>
                        <h1 className="text-2xl font-bold">Investigație Activă</h1>
                        <p className="text-slate-400 text-sm">Monitorizare în timp real</p>
                    </div>
                </div>
            </header>

            <main className="flex-1 px-4 sm:px-6 -mt-10 relative z-20 pb-12">
                <div className="max-w-6xl mx-auto">

                    {/* Panou Control */}
                    <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 mb-8 flex flex-col sm:flex-row justify-between items-center gap-6">
                        <div>
                            <h2 className="text-lg font-bold text-slate-800 mb-2">Configurează Investigația</h2>
                            <div className="flex flex-col gap-1">
                                <label className="text-xs font-bold text-slate-500 uppercase">Alege Zona de Interes</label>
                                <div className="relative">
                                    <MapPin size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-blue-500" />
                                    <select
                                        value={currentZone}
                                        onChange={(e) => setCurrentZone(e.target.value)}
                                        className="pl-10 pr-8 py-2 border border-slate-200 rounded-lg bg-slate-50 text-slate-700 font-bold focus:ring-2 focus:ring-blue-500 outline-none appearance-none min-w-[250px]"
                                    >
                                        {Object.entries(ZONES).map(([key, zone]) => (
                                            <option key={key} value={key}>{zone.name}</option>
                                        ))}
                                    </select>
                                </div>
                                {dateInfo && (
                                    <span className="text-xs text-slate-400 mt-2 block">
                                        Perioada datelor: {new Date(dateInfo.start).toLocaleDateString('ro-RO')} - {new Date(dateInfo.end).toLocaleDateString('ro-RO')}
                                    </span>
                                )}
                            </div>
                        </div>

                        <div className="flex gap-3">
                            <button
                                onClick={handleShare}
                                className="px-4 py-4 rounded-xl font-bold text-slate-600 bg-white border border-slate-200 hover:bg-slate-50 transition shadow-sm flex items-center gap-2"
                            >
                                <Share2 size={20} /> <span className="hidden sm:inline">Share Raport</span>
                            </button>

                            <button
                                onClick={() => loadData()}
                                disabled={loading}
                                className={`px-8 py-4 rounded-xl font-bold text-white transition-all shadow-xl flex items-center gap-3 text-lg
                    ${loading ? 'bg-slate-400 cursor-not-allowed' : 'bg-gradient-to-r from-orange-600 to-orange-500 hover:from-orange-500 hover:to-orange-400 hover:-translate-y-1'}
                `}
                            >
                                {loading ? <> <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Analizăm... </> : <> <Info size={20} /> Rulează Investigația </>}
                            </button>
                        </div>
                    </div>

                    {/* Rezultate */}
                    {insightText && (
                        <div className="mb-8 animate-fade-in-up">
                            <div className="bg-blue-600 rounded-2xl p-6 text-white shadow-lg relative overflow-hidden">
                                <div className="relative z-10 flex items-start gap-4">
                                    <div className="p-3 bg-white/20 rounded-xl backdrop-blur-md">
                                        <Info size={32} />
                                    </div>
                                    <div>
                                        <h3 className="font-bold text-xl mb-2 opacity-90">Rezumatul Investigației</h3>
                                        <p className="leading-relaxed opacity-95 text-blue-50 whitespace-pre-line">{insightText}</p>
                                    </div>
                                </div>
                                <div className="absolute top-0 right-0 w-64 h-64 bg-white/5 rounded-full blur-3xl -translate-y-1/2 translate-x-1/2"></div>
                            </div>
                        </div>
                    )}

                    <div className="flex flex-col gap-8">
                        {/* Harta Centrată */}
                        <div className="w-full bg-white rounded-3xl shadow-sm border border-slate-100 overflow-hidden h-[500px] relative group">
                            <div className="absolute top-4 left-4 z-[400] bg-white/90 backdrop-blur px-3 py-1 rounded-full text-xs font-bold text-slate-500 border border-slate-200 shadow-sm">
                                Hartă Interactivă
                            </div>
                            <Map points={data} center={mapCenter} />
                            {data.length === 0 && !loading && (
                                <div className="absolute inset-0 flex items-center justify-center bg-slate-50/50">
                                    <p className="text-slate-400 font-bold">Apasă pe "Rulează Investigația" pentru date</p>
                                </div>
                            )}
                            {loading && estimatedTime && (
                                <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/80 z-[500] backdrop-blur-sm">
                                    <div className="w-12 h-12 border-4 border-orange-500 border-t-transparent rounded-full animate-spin mb-4"></div>
                                    <h3 className="text-xl font-bold text-slate-800">Analizăm datele...</h3>
                                    <p className="text-slate-600 font-medium mt-2">Timp estimat: <span className="text-orange-600">{estimatedTime}</span></p>
                                    <p className="text-slate-400 text-sm mt-1">Se prelucrează {dataCount} puncte de interes</p>
                                </div>
                            )}
                        </div>

                        {/* Statistici - 3 Coloane */}
                        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                            {/* Top Exploatatori (Volum) */}
                            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 h-full">
                                <h3 className="text-lg font-bold text-slate-700 mb-4 flex items-center gap-2">
                                    <Axe className="text-orange-600" size={20} />
                                    Top Exploatatori (Volum)
                                </h3>
                                <div className="space-y-3">
                                    {exploiters.length === 0 && !loading ? <p className="text-sm text-slate-400">Nu sunt date disponibile.</p> :
                                        exploiters.map((comp, idx) => (
                                            <div key={idx} className="flex justify-between items-center text-sm border-b border-slate-50 pb-2 last:border-0">
                                                <span className="font-bold text-slate-700 truncate w-2/3" title={comp.name}>{comp.name}</span>
                                                <span className="text-orange-600 font-mono">{comp.total_volume.toLocaleString(undefined, { maximumFractionDigits: 0 })} m³</span>
                                            </div>
                                        ))
                                    }
                                </div>
                            </div>

                            {/* Top Destinatari (Volum) */}
                            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 h-full">
                                <h3 className="text-lg font-bold text-slate-700 mb-4 flex items-center gap-2">
                                    <Factory className="text-blue-600" size={20} />
                                    Top Destinatari (Volum)
                                </h3>
                                <div className="space-y-3">
                                    {recipients.length === 0 && !loading ? <p className="text-sm text-slate-400">Nu sunt date disponibile.</p> :
                                        recipients.map((comp, idx) => (
                                            <div key={idx} className="flex justify-between items-center text-sm border-b border-slate-50 pb-2 last:border-0">
                                                <span className="font-bold text-slate-700 truncate w-2/3" title={comp.name}>{comp.name}</span>
                                                <span className="text-blue-600 font-mono">{comp.total_volume.toLocaleString(undefined, { maximumFractionDigits: 0 })} m³</span>
                                            </div>
                                        ))
                                    }
                                </div>
                            </div>

                            {/* Top risc montan (Volum estimat) */}
                            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100 h-full">
                                <h3 className="text-lg font-bold text-slate-700 mb-4 flex items-center gap-2">
                                    <Mountain className="text-red-600" size={20} />
                                    Zone de risc (Volum estimat)
                                </h3>
                                <div className="space-y-3">
                                    {mountainRiskStats.length === 0 && !loading ? <p className="text-sm text-slate-400">Nu a fost detectată activitate intensă la altitudine.</p> :
                                        mountainRiskStats.map((comp, idx) => (
                                            <div key={idx} className="flex flex-col border-b border-slate-50 pb-2 last:border-0">
                                                <div className="flex justify-between items-center text-sm">
                                                    <span className="font-bold text-slate-700 truncate w-2/3" title={comp.name}>{comp.name}</span>
                                                    <span className="text-red-600 font-mono">~{comp.volume.toLocaleString(undefined, { maximumFractionDigits: 0 })} m³</span>
                                                </div>
                                                <div className="text-xs text-slate-400 mt-1 pl-1 flex items-center gap-1">
                                                    <Mountain size={12} />
                                                    Cotă: {Math.round(comp.minElev)}m - {Math.round(comp.maxElev)}m
                                                </div>
                                            </div>
                                        ))
                                    }
                                </div>
                                <p className="text-xs text-slate-400 mt-4 italic">* Volum estimat bazat pe media istorică a operatorului per transport.</p>
                            </div>
                        </div>

                        {/* Chart Statistici (Centrat) */}
                        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-100">
                            <h3 className="text-lg font-bold text-slate-700 mb-4 text-center">Analiză Distribuție Cotă Risc</h3>
                            <Stats data={data} />
                        </div>
                    </div>

                </div>
            </main>
        </div>
    );
};

export default Dashboard;