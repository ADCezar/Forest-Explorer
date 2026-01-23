import { Link } from 'react-router-dom';
import { Trees, Mountain, ArrowRight, ShieldAlert } from 'lucide-react';

const Home = () => {
    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-900 to-slate-800 flex flex-col justify-center items-center p-6 text-white">
            <div className="max-w-3xl backdrop-blur-xl bg-white/10 p-12 rounded-3xl shadow-2xl border border-white/20 text-center">

                <div className="flex justify-center mb-6">
                    <div className="p-5 bg-orange-500/20 rounded-full text-orange-400 ring-2 ring-orange-500/50 shadow-[0_0_30px_rgba(249,115,22,0.3)]">
                        <ShieldAlert size={80} strokeWidth={1.5} />
                    </div>
                </div>

                <h1 className="text-5xl font-extrabold mb-6 tracking-tight bg-gradient-to-r from-orange-200 to-orange-500 bg-clip-text text-transparent pb-2">
                    Forest Intelligence Explorer
                </h1>

                <p className="text-xl text-slate-300 mb-10 leading-relaxed font-light">
                    Un instrument avansat de investigație pentru monitorizarea exploatărilor forestiere în zonele montane vulnerabile.
                    <span className="block mt-2 text-sm text-slate-400 opacity-80">Identifică, Analizează, Raportează.</span>
                </p>

                {/* Carduri explicative API */}
                <div className="grid md:grid-cols-2 gap-6 mb-8 text-left">
                    <div className="bg-slate-800/50 p-6 rounded-2xl border border-slate-700/50 hover:bg-slate-800 transition">
                        <h3 className="font-bold text-blue-300 flex items-center gap-3 text-lg mb-3">
                            <Trees size={20} /> Data Intelligence
                        </h3>
                        <p className="text-sm text-slate-400 leading-relaxed mb-2">
                            Integrăm <strong>ZebraHack API</strong> pentru date brute:
                        </p>
                        <ul className="text-xs text-slate-500 font-mono space-y-1 ml-1">
                            <li>• GET /heatmap - Distribuție spațială</li>
                            <li>• GET /insights/range - Calibrare temporală</li>
                            <li>• GET /area/companies - Volume & Operatori</li>
                        </ul>
                    </div>

                    <div className="bg-slate-800/50 p-6 rounded-2xl border border-slate-700/50 hover:bg-slate-800 transition">
                        <h3 className="font-bold text-emerald-300 flex items-center gap-3 text-lg mb-3">
                            <Mountain size={20} /> Context Public
                        </h3>
                        <p className="text-sm text-slate-400 leading-relaxed mb-2">
                            Îmbogățim analiza cu <strong>Open-Meteo Elevation API</strong>:
                        </p>
                        <ul className="text-xs text-slate-500 font-mono space-y-1 ml-1">
                            <li>• v1/elevation - Model altimetric digital</li>
                        </ul>
                        <p className="text-xs text-slate-400 mt-2">
                            Corelăm altitudinea ({'>'}800m) cu volumele de masă lemnoasă pentru a detecta riscul de eroziune.
                        </p>
                    </div>
                </div>

                <div className="text-xs text-slate-500 mb-8 max-w-2xl mx-auto italic">
                    * Notă Etică: Această aplicație folosește date publice pentru a genera ipoteze de investigație.
                    O "zonă roșie" indică risc potențial, nu neapărat ilegalitate. Interpretarea necesită validare în teren.
                </div>

                <div className="space-y-6">
                    <Link to="/dashboard" className="group inline-flex items-center gap-3 bg-gradient-to-r from-orange-600 to-orange-500 hover:from-orange-500 hover:to-orange-400 text-white px-10 py-5 rounded-2xl font-bold text-lg transition-all shadow-xl hover:shadow-orange-500/20 hover:-translate-y-1">
                        Deschide Consola de Investigație <ArrowRight className="group-hover:translate-x-1 transition-transform" />
                    </Link>
                </div>

            </div>
        </div>
    );
};

export default Home;