<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('packing_list_items', function (Blueprint $table) {
            $table->boolean('is_repeating')->default(false);
        });

        Schema::table('public_list_items', function (Blueprint $table) {
            $table->boolean('is_repeating')->default(false);
        });
    }

    public function down(): void
    {
        Schema::table('public_list_items', function (Blueprint $table) {
            $table->dropColumn('is_repeating');
        });

        Schema::table('packing_list_items', function (Blueprint $table) {
            $table->dropColumn('is_repeating');
        });
    }
};
