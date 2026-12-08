<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Run the migrations.
     */
    public function up(): void
    {
        Schema::table('public_lists', function (Blueprint $table) {
            // D-32：既存の公開リストも、本人が選ぶまでは表示名を公開しない。
            $table->boolean('show_display_name')->default(false);
        });
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        Schema::table('public_lists', function (Blueprint $table) {
            $table->dropColumn('show_display_name');
        });
    }
};
